import { useState } from 'react';
import { ClipboardPaste, CloudUpload, Copy, CopyPlus, FolderOpen } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { MenuItem, MenuSeparator, MenuSurface, UiConfirm } from '@/components/ui';
import { useNodeActions, type DownloadTarget, type NodeAction } from '../overlays/nodeActions';
import type { CanvasNode } from '../domain/canvasNodes';
import type { ContextMenuState } from '../state/canvasUiStore';
import { useCanvasActions } from '../engine/canvasActions';
import { usePanelStateStore } from '@/stores/panelStateStore';
import { openMediaViewer } from '@/features/viewer/viewerStore';
import { showErrorDialog } from '../application/errorDialog';
import { isImageHostConfigured, uploadChannelReferenceToConfiguredHost } from '@/features/channels/application/referenceHosting';
import { isPublicReferenceUrl } from '@/features/channels/domain/referenceErrors';
import { useSettingsStore } from '@/stores/settingsStore';
import { openSettingsDialog } from '@/features/settings/settingsEvents';

/** Node title menu and right click share the toolbar's authoritative action list. */
export function SingleNodeMenu({ node, menu, onClose }: { node: CanvasNode; menu: ContextMenuState; onClose(): void }) {
  const { t } = useTranslation();
  const actions = useNodeActions(node);
  const canvas = useCanvasActions();
  const [downloads, setDownloads] = useState<DownloadTarget[] | null>(null);
  const [refreshConfirm, setRefreshConfirm] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshStatus, setRefreshStatus] = useState('');
  const settings = useSettingsStore(state => state.imageHostSettings);
  const localImage = 'imageUrl' in node.data && typeof node.data.imageUrl === 'string' && node.data.imageUrl.trim()
    && !isPublicReferenceUrl(node.data.imageUrl) ? node.data.imageUrl : undefined;
  const refresh = async () => {
    if (!localImage) return;
    setRefreshing(true); setRefreshStatus('');
    try {
      const result = await uploadChannelReferenceToConfiguredHost({ kind: 'image', assetId: node.id, path: localImage, mime: 'image/*' }, { confirmed: true }, 0, true);
      setRefreshStatus(t(new URL(result.path).search || new URL(result.path).hash ? 'reference.refreshTemporary' : 'reference.refreshSuccess'));
    } catch (error) {
      setRefreshStatus(t('reference.refreshFailure'));
      await showErrorDialog(error instanceof Error ? error.message : String(error), t('common.error'));
    } finally { setRefreshing(false); }
  };
  const run = async (action: NodeAction) => {
    const effect = action.effect;
    if (effect.kind === 'download' && effect.targets.length > 1) { setDownloads(effect.targets); return; }
    onClose();
    try {
      if (effect.kind === 'run') await effect.run();
      else if (effect.kind === 'download') await effect.targets[0]?.save();
      else if (effect.kind === 'preview') openMediaViewer([{ id: node.id, kind: effect.media, source: effect.source, title: String(node.data.displayName ?? '') }]);
      else usePanelStateStore.getState().openPanel(effect.panel, { nodeId: node.id, buttonKey: effect.panel, fallbackRect: new DOMRect(menu.clientX, menu.clientY, 1, 1) }, 'click');
    } catch (cause) { await showErrorDialog(cause instanceof Error ? cause.message : String(cause), t('common.error')); }
  };
  const invoke = (action: () => void) => { onClose(); action(); };
  return <><MenuSurface anchor={menu.anchor ?? { x: menu.clientX, y: menu.clientY }} onClose={refreshConfirm ? () => {} : onClose} label={t('rework.canvas.menu.node')}>
    {downloads ? downloads.map((target, index) => <MenuItem key={index} icon={<FolderOpen />} label={target.label} onClick={() => { onClose(); void target.save().catch((cause: unknown) => showErrorDialog(String(cause), t('common.error'))); }} />) : <>
      <MenuItem icon={<Copy />} label={t('nodeToolbar.copyNode')} onClick={() => invoke(canvas.copySelection)} />
      <MenuItem icon={<CopyPlus />} label={t('rework.canvas.menu.duplicate')} onClick={() => invoke(canvas.duplicateSelection)} />
      <MenuItem icon={<ClipboardPaste />} label={t('nodeToolbar.paste')} onClick={() => invoke(() => void canvas.clipboard.pasteAt({ nodeId: node.id, flowPosition: menu.flowPosition }))} />
      <MenuSeparator />
      {actions.map((action) => <MenuItem key={action.id} icon={action.icon} label={action.label} onClick={() => void run(action)} />)}
      {localImage && <MenuItem icon={<CloudUpload />} disabled={refreshing} label={t(refreshing ? 'reference.refreshRunning' : isImageHostConfigured(settings) ? 'reference.refreshImage' : 'reference.configureHost')} onClick={() => {
        if (isImageHostConfigured(settings)) setRefreshConfirm(true);
        else invoke(() => openSettingsDialog({ category: 'imageHosting' }));
      }} />}
      {refreshStatus && <p role="status" className="px-3 py-1 text-xs text-text-muted max-w-56">{refreshStatus}</p>}
    </>}
  </MenuSurface>
  <UiConfirm isOpen={refreshConfirm} tone="primary" title={t('reference.refreshImage')} description={t('reference.refreshDescription')}
    confirmLabel={t('reference.uploadConfirm')} onConfirm={() => void refresh()} onClose={() => setRefreshConfirm(false)} />
  </>;
}
