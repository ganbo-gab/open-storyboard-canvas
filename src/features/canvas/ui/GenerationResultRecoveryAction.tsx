import { RotateCcw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { UiButton } from '@/components/ui';
import { useCanvasStore } from '@/stores/canvasStore';
import { buildRetryGenerationFetchPatch, canRetryGenerationFetch } from '../application/generationRetry';

/** Reuses the same original-result recovery command as the node toolbar. */
export function GenerationResultRecoveryAction({ nodeId }: { nodeId: string }) {
  const { t } = useTranslation();
  const available = useCanvasStore(state => canRetryGenerationFetch(state.nodes.find(node => node.id === nodeId)));
  if (!available) return null;
  return <UiButton className="nodrag nopan mt-1" size="sm" icon={<RotateCcw />} onClick={(event) => {
    event.stopPropagation();
    const state = useCanvasStore.getState();
    const node = state.nodes.find(candidate => candidate.id === nodeId);
    if (node && canRetryGenerationFetch(node)) state.updateNodeData(nodeId, buildRetryGenerationFetchPatch(node));
  }}>{t('nodeToolbar.retryFetch')}</UiButton>;
}
