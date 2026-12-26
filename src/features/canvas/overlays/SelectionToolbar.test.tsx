// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ReactFlowProvider } from '@xyflow/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useCanvasStore } from '@/stores/canvasStore';
import { CANVAS_NODE_TYPES, isTagGroupNode, type CanvasNode } from '../domain/canvasNodes';
import { SelectionToolbar } from './SelectionToolbar';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../engine/canvasActions', () => ({ useCanvasActions: () => ({}) }));
afterEach(cleanup);

it('creates a frame around all 16 selected nodes beyond the old size cap, as one undoable edit', async () => {
  const nodes: CanvasNode[] = Array.from({ length: 16 }, (_, index) => ({
    id: `frame-${index}`, type: CANVAS_NODE_TYPES.upload, selected: true,
    position: { x: 100 + index % 4 * 700, y: 150 + Math.floor(index / 4) * 500 },
    measured: { width: 600, height: 400 }, style: { width: 600, height: 400 },
    data: { imageUrl: null, previewImageUrl: null, aspectRatio: '3:2' },
  }));
  useCanvasStore.setState({ nodes, edges: [], revision: 0, history: { past: [], future: [] }, dragHistorySnapshot: null });
  render(<ReactFlowProvider initialNodes={nodes}><SelectionToolbar scheduleCanvasPersist={vi.fn()} /></ReactFlowProvider>);
  fireEvent.click(screen.getByRole('button', { name: 'canvas.batchToolbar.tagGroup' }));
  await waitFor(() => expect(useCanvasStore.getState().nodes.some(isTagGroupNode)).toBe(true));
  const group = useCanvasStore.getState().nodes.find(isTagGroupNode)!;
  expect(group.data.memberNodeIds).toEqual(nodes.map(node => node.id));
  for (const member of nodes) {
    expect(group.position.x).toBeLessThan(member.position.x);
    expect(group.position.y).toBeLessThan(member.position.y);
    expect(group.position.x + Number(group.style?.width)).toBeGreaterThan(member.position.x + 600);
    expect(group.position.y + Number(group.style?.height)).toBeGreaterThan(member.position.y + 400);
  }
  expect(useCanvasStore.getState().history.past).toHaveLength(1);
  expect(useCanvasStore.getState().undo()).toBe(true);
  expect(useCanvasStore.getState().nodes.some(isTagGroupNode)).toBe(false);
  expect(useCanvasStore.getState().redo()).toBe(true);
  expect(useCanvasStore.getState().nodes.find(isTagGroupNode)?.style).toEqual(group.style);
});
