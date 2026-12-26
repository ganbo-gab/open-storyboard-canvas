// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useChannelCatalogProviders } from './channelCatalog';
import { useChannelStore, getChannelCredential, getChannelCredentialRef } from '../store/channelStore';
import { createChannel, updateChannel } from './channelService';
import { useMemorySecretVault } from '@/features/secrets/testSupport';
import { secretStore, secretToken, useSecretStatusStore, type SecretRef } from '@/features/secrets/secretStore';
import { hasCustomProviderCredential } from '@/features/canvas/application/providerAvailability';
import type { ChannelProfileV2 } from '../domain/profile';
import { createChannelHttpTransport } from '../runtime/transport';

useMemorySecretVault();
beforeEach(() => useChannelStore.setState({ channels: [], migratedLegacyIds: [] }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const profile: ChannelProfileV2 = { version: 2, id: 'key-update-qa', name: 'Key test', baseUrl: 'https://example.test', auth: { type: 'bearer' },
  operations: { 'image.generate': { method: 'POST', path: '/images', body: 'json', template: { prompt: '{{prompt}}' }, response: { mode: 'sync', outputs: [{ path: 'url', as: 'url' }] } } },
  models: [{ id: 'image', operations: ['image.generate'], params: [] }] };

it('refreshes model availability when a saved reference is unlocked without a channel edit or new token', async () => {
  await createChannel(profile, 'old-fixture-key');
  const token = getChannelCredential(profile.id);
  const reference = getChannelCredentialRef(profile.id)!;
  const { result } = renderHook(() => useChannelCatalogProviders());
  expect(hasCustomProviderCredential(result.current[0])).toBe(true);
  const available = result.current;
  act(() => useSecretStatusStore.setState({ states: { [JSON.stringify([reference.namespace, reference.id])]: 'locked' } }));
  expect(result.current).not.toBe(available);
  expect(result.current[0].credentialState).toBe('locked');
  expect(hasCustomProviderCredential(result.current[0])).toBe(false);
  await act(async () => { await secretStore.set(reference, 'replacement-fixture-key'); });
  expect(getChannelCredential(profile.id)).toBe(token);
  expect(result.current[0].credentialState).toBe('present');
  expect(hasCustomProviderCredential(result.current[0])).toBe(true);
  expect(await secretStore.get(reference)).toBe('replacement-fixture-key');
});

it('keeps the prior migrated binding when saving a replacement credential fails', async () => {
  const migrated: SecretRef = { namespace: 'provider', id: 'old-migrated-binding' };
  await secretStore.set(migrated, 'original-fixture-key');
  await createChannel(profile, secretToken(migrated));
  vi.spyOn(secretStore, 'set').mockRejectedValueOnce(new Error('fixture write denied'));
  await expect(updateChannel(profile.id, profile, 'new-fixture-key')).rejects.toThrow('denied');
  expect(getChannelCredentialRef(profile.id)).toEqual(migrated);
  expect(await secretStore.get(migrated)).toBe('original-fixture-key');
  expect(useChannelStore.getState().channels).toHaveLength(1);
});

it('replaces the key in the same channel and exposes only its reference', async () => {
  await createChannel(profile, 'old-fixture-key');
  const originalId = getChannelCredentialRef(profile.id);
  await updateChannel(profile.id, profile, 'new-fixture-key');
  expect(getChannelCredentialRef(profile.id)).toEqual(originalId);
  expect(await secretStore.get(originalId!)).toBe('new-fixture-key');
  expect(JSON.stringify(useChannelStore.getState())).not.toContain('new-fixture-key');
  expect(useChannelStore.getState().channels).toHaveLength(1);
});

it('uses the replacement key on the next request even when the transport and token already existed', async () => {
  await createChannel(profile, 'old-fixture-key');
  const token = getChannelCredential(profile.id);
  const fetch = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => new Response('{}', { status: 200 }));
  vi.stubGlobal('fetch', fetch);
  const transport = createChannelHttpTransport();
  const request = { method: 'GET' as const, url: 'https://example.test/models', headers: { Authorization: `Bearer ${token}` }, body: { mode: 'none' as const } };
  await transport(request);
  await updateChannel(profile.id, profile, 'new-fixture-key');
  await transport(request);
  expect(fetch.mock.calls.map(([, init]) => init?.headers)).toEqual([
    { Authorization: 'Bearer old-fixture-key' }, { Authorization: 'Bearer new-fixture-key' },
  ]);
  expect(getChannelCredential(profile.id)).toBe(token);
});
