// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useCanvasStore } from '@/stores/canvasStore';
import { CANVAS_NODE_TYPES, type CanvasNode } from '../domain/canvasNodes';
import { GenerationResultRecoveryAction } from './GenerationResultRecoveryAction';
import { resolveResultFaceState, ResultProblemFace } from './NodeGenerationFace';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
afterEach(cleanup);
it.each([true, false])('shows inline result recovery only with a safe original handle (%s)', safe => {
  const node: CanvasNode = { id: 'result', type: CANVAS_NODE_TYPES.exportImage, position: { x: 0, y: 0 }, data: {
    imageUrl: null, previewImageUrl: null, aspectRatio: '1:1', generationError: 'Download failed', isGenerating: false,
    generationJobId: 'original-job', generationJobState: 'recoverable_wait', generationSafeRecoveryAvailable: safe,
  } };
  useCanvasStore.setState({ nodes: [node], edges: [] });
  render(<ResultProblemFace face={resolveResultFaceState({ hasMedia: false, busy: false, jobState: 'recoverable_wait', error: 'Download failed', safeRecovery: safe })}
    failedTitle="Failed" action={<GenerationResultRecoveryAction nodeId="result" />} />);
  if (!safe) { expect(screen.queryByRole('button')).toBeNull(); return; }
  fireEvent.click(screen.getByRole('button', { name: 'nodeToolbar.retryFetch' }));
  expect(useCanvasStore.getState().nodes[0].data).toMatchObject({ generationJobId: 'original-job', isGenerating: true, generationError: null });
  expect(screen.queryByRole('button')).toBeNull();
});
