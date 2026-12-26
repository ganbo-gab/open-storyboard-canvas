// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SingleNodeMenu } from './SingleNodeMenu';
import { CANVAS_NODE_TYPES, type CanvasNode } from '../domain/canvasNodes';
import { useSettingsStore, DEFAULT_IMAGE_HOST_SETTINGS } from '@/stores/settingsStore';

const upload = vi.hoisted(() => vi.fn());
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../overlays/nodeActions', () => ({ useNodeActions: () => [] }));
vi.mock('../engine/canvasActions', () => ({ useCanvasActions: () => ({}) }));
vi.mock('@/features/channels/application/referenceHosting', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/features/channels/application/referenceHosting')>(),
  uploadChannelReferenceToConfiguredHost: upload,
}));
beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  upload.mockReset().mockResolvedValue({ kind: 'image', path: 'https://cdn.example/fresh.png' });
  useSettingsStore.setState({ imageHostSettings: { ...DEFAULT_IMAGE_HOST_SETTINGS, enabled: true, uploadUrl: 'https://uploads.example/image' } });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
it('refreshes only the clicked local image and only after explicit confirmation', async () => {
  const node: CanvasNode = { id: 'one-image', type: CANVAS_NODE_TYPES.exportImage, position: { x: 0, y: 0 }, data: { imageUrl: '/local/a.png', previewImageUrl: '/local/a-preview.png', aspectRatio: '1:1' } };
  render(<SingleNodeMenu node={node} menu={{ nodeId: node.id, clientX: 10, clientY: 10, flowPosition: { x: 0, y: 0 } }} onClose={() => {}} />);
  fireEvent.click(screen.getByRole('menuitem', { name: 'reference.refreshImage' }));
  expect(upload).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'reference.uploadConfirm' }));
  await waitFor(() => expect(screen.getByText('reference.refreshSuccess')).toBeTruthy());
  expect(upload).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ assetId: node.id, path: '/local/a.png' }), { confirmed: true }, 0, true);
});
