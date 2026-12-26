import { beforeEach, describe, expect, it, vi } from 'vitest';
import { customHttpRequest } from '@/commands/ai';
import { imageUrlToDataUrl } from './imageData';
import { uploadImageToConfiguredHost } from './imageHosting';
import { DEFAULT_IMAGE_HOST_SETTINGS, normalizeImageHostSettings } from '@/features/settings/imageHostSettings';
import { secretToken } from '@/features/secrets/secretStore';
import { clearHostedImageCache } from './hostedImageCache';
import { readWorkspaceRecord, writeWorkspaceRecord } from '@/features/assets/application/assetMediaStorage';

vi.mock('@/commands/ai', () => ({ customHttpRequest: vi.fn() }));
vi.mock('./imageData', () => ({ imageUrlToDataUrl: vi.fn(async () => 'data:image/png;base64,AAAA') }));
const cache = vi.hoisted(() => new Map<string, unknown>());
vi.mock('@/features/assets/application/assetMediaStorage', () => ({
  readWorkspaceRecord: vi.fn(async (_store: string, key: string) => cache.get(key)),
  writeWorkspaceRecord: vi.fn(async (_store: string, key: string, value: unknown) => { cache.set(key, value); }),
}));
const settings = { ...DEFAULT_IMAGE_HOST_SETTINGS, enabled: true, uploadUrl: 'https://uploads.example/custom-upload', fileField: 'picture', responseUrlPath: '$.result.files[0].url' };
beforeEach(async () => { await clearHostedImageCache(); cache.clear(); vi.clearAllMocks(); vi.mocked(imageUrlToDataUrl).mockResolvedValue('data:image/png;base64,AAAA'); vi.mocked(customHttpRequest).mockResolvedValue({ status: 200, text: '{"result":{"files":[{"url":"https://cdn.example/image.png"}]}}' }); });

describe('explicit generic image uploads', () => {
  it('keeps a successful upload when optional reuse storage fails', async () => {
    vi.mocked(readWorkspaceRecord).mockRejectedValueOnce(new Error('cache unavailable'));
    vi.mocked(writeWorkspaceRecord).mockRejectedValueOnce(new Error('cache write failed'));
    expect(await uploadImageToConfiguredHost('/local/a.png', 0, settings)).toBe('https://cdn.example/image.png');
    expect(customHttpRequest).toHaveBeenCalledTimes(1);
    expect(await uploadImageToConfiguredHost('/local/a.png', 0, settings)).toBe('https://cdn.example/image.png');
    expect(customHttpRequest).toHaveBeenCalledTimes(1);
  });
  it('refreshes exactly one local image without clearing the reuse of other images', async () => {
    vi.mocked(imageUrlToDataUrl).mockImplementation(async source => source.endsWith('a.png') ? 'data:image/png;base64,AAAA' : 'data:image/png;base64,BBBB');
    await uploadImageToConfiguredHost('/local/a.png', 0, settings);
    await uploadImageToConfiguredHost('/local/b.png', 1, settings);
    vi.mocked(customHttpRequest).mockResolvedValueOnce({ status: 200, text: '{"result":{"files":[{"url":"https://cdn.example/fresh.png"}]}}' });
    expect(await uploadImageToConfiguredHost('/local/a.png', 0, settings, true)).toBe('https://cdn.example/fresh.png');
    expect(await uploadImageToConfiguredHost('/local/a.png', 0, settings)).toBe('https://cdn.example/fresh.png');
    expect(await uploadImageToConfiguredHost('/local/b.png', 1, settings)).toBe('https://cdn.example/image.png');
    expect(customHttpRequest).toHaveBeenCalledTimes(3);
  });
  it('does not persist or reuse temporary URLs with opaque provider-specific expiry parameters', async () => {
    vi.mocked(customHttpRequest).mockResolvedValue({ status: 200, text: '{"result":{"files":[{"url":"https://cdn.example/image.png?e=1&sig=z"}]}}' });
    await uploadImageToConfiguredHost('/local/a.png', 0, settings);
    await uploadImageToConfiguredHost('/local/a.png', 0, settings);
    expect(customHttpRequest).toHaveBeenCalledTimes(2);
    expect(JSON.stringify([...cache.values()])).not.toContain('sig=');
  });
  it('allows a new upload after clearing stale links and does not reuse signed links', async () => {
    await uploadImageToConfiguredHost('/local/a.png', 0, settings);
    await clearHostedImageCache();
    await uploadImageToConfiguredHost('/local/a.png', 0, settings);
    expect(customHttpRequest).toHaveBeenCalledTimes(2);
    await clearHostedImageCache();
    vi.mocked(customHttpRequest).mockResolvedValue({ status: 200, text: '{"result":{"files":[{"url":"https://cdn.example/image.png?signature=short-lived"}]}}' });
    await uploadImageToConfiguredHost('/local/a.png', 0, settings);
    await uploadImageToConfiguredHost('/local/a.png', 0, settings);
    expect(customHttpRequest).toHaveBeenCalledTimes(4);
  });
  it('reuses identical image bytes across paths and concurrent requests, but reuploads changed bytes or hosts', async () => {
    await Promise.all([uploadImageToConfiguredHost('/local/a.png', 0, settings), uploadImageToConfiguredHost('/local/b.png', 1, settings)]);
    await uploadImageToConfiguredHost('/local/c.png', 0, settings);
    expect(customHttpRequest).toHaveBeenCalledOnce();
    vi.mocked(imageUrlToDataUrl).mockResolvedValue('data:image/png;base64,BBBB');
    await uploadImageToConfiguredHost('/local/a.png', 0, settings);
    await uploadImageToConfiguredHost('/local/a.png', 0, { ...settings, uploadUrl: 'https://other.example/upload' });
    expect(customHttpRequest).toHaveBeenCalledTimes(3);
    expect(JSON.stringify([...cache.values()])).not.toContain('base64');
  });
  it('uploads Windows WebView asset URLs as local media instead of passing them to the provider', async () => {
    await uploadImageToConfiguredHost('http://asset.localhost/C%3A%5Cimages%5Ca.png', 0, settings);
    expect(customHttpRequest).toHaveBeenCalledOnce();
  });
  it('uses exactly the configured endpoint, file field, vault references and JSON path', async () => {
    const token = secretToken({ namespace: 'image-host', id: 'custom/auth' });
    expect(await uploadImageToConfiguredHost('/local/image.png', 2, { ...settings, extraHeaders: { Authorization: token, 'X-Format': token } })).toBe('https://cdn.example/image.png');
    expect(customHttpRequest).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      url: settings.uploadUrl, method: 'POST', headers: { Accept: 'application/json', Authorization: token, 'X-Format': token }, bodyMode: 'multipart',
      multipart: { files: [{ name: 'picture', fileName: 'reference-3.png', dataUrl: 'data:image/png;base64,AAAA' }] },
    }));
  });
  it('does not convert or send local bytes for disabled, retired or incomplete configurations', async () => {
    const retired = normalizeImageHostSettings({ enabled: true, provider: 'pixhost', pixhost: { apiBaseUrl: 'https://api.pixhost.to' } });
    for (const candidate of [DEFAULT_IMAGE_HOST_SETTINGS, retired, { ...settings, uploadUrl: '' }, { ...settings, responseUrlPath: '' }]) {
      await expect(uploadImageToConfiguredHost('/local/image.png', 0, candidate)).rejects.toThrow();
    }
    expect(imageUrlToDataUrl).not.toHaveBeenCalled();
    expect(customHttpRequest).not.toHaveBeenCalled();
  });
  it('keeps existing hosted media without contacting a host', async () => {
    expect(await uploadImageToConfiguredHost('https://old-host.example/existing.png', 0, DEFAULT_IMAGE_HOST_SETTINGS)).toBe('https://old-host.example/existing.png');
    expect(customHttpRequest).not.toHaveBeenCalled();
  });
  it.each(['not json', '{"result":{"files":[{"url":"file:///private/image.png"}]}}', '{"url":"https://fallback.example/not-configured.png"}'])('rejects an invalid configured response %s without guessing a fallback or retrying', async (text) => {
    vi.mocked(customHttpRequest).mockResolvedValue({ status: 200, text });
    await expect(uploadImageToConfiguredHost('/local/image.png', 0, settings)).rejects.toThrow(/JSON|URL/);
    expect(customHttpRequest).toHaveBeenCalledOnce();
  });
  it('never retries an ambiguous transport failure', async () => {
    vi.mocked(customHttpRequest).mockRejectedValue(new Error('connection lost'));
    await expect(uploadImageToConfiguredHost('/local/image.png', 0, settings)).rejects.toThrow('connection lost');
    expect(customHttpRequest).toHaveBeenCalledOnce();
  });
});
