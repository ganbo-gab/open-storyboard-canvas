// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { listModelModes } from '@/features/channels/application/modelModes';
import type { ModelSpec } from '@/features/channels/domain/profile';
import { DEFAULT_VIDEO_INPUT_SCHEMA } from '../application/videoInputSchema';
import { resolveVideoModelConfig, type VideoCatalogEntry, type VideoModelConfigValue } from '../application/videoModelCatalog';
import { VideoModelControls, pickVideoModelConfig } from './VideoParams';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
beforeEach(() => vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function entry(withDefault = true): VideoCatalogEntry {
  const model: ModelSpec = { id: 'video', operations: ['video.generate'], params: [
    { key: 'duration', label: '时长', type: 'number', min: 5, max: 15, step: 1, ...(withDefault ? { default: 10 } : {}) },
  ] };
  return { id: 'custom:channel:video', providerId: 'channel', providerLabel: 'Test', modelId: 'video', modelLabel: 'Video',
    supportedDurations: withDefault ? ['10'] : [], supportedResolutions: [], supportedAspectRatios: [],
    usable: true, inputSchema: DEFAULT_VIDEO_INPUT_SCHEMA, channelModelRef: { profileId: 'channel', modelId: 'video' }, modes: listModelModes(model) };
}

it('lets users edit a declared duration range and retains the value through config resolution', () => {
  const catalog = [entry()];
  const changed = vi.fn();
  function Fixture() {
    const [value, setValue] = useState<VideoModelConfigValue | undefined>(pickVideoModelConfig(catalog[0], undefined));
    return <VideoModelControls catalog={catalog} value={resolveVideoModelConfig(catalog, value)} imageCount={0} onChange={next => { changed(next); setValue(next); }} />;
  }
  render(<Fixture />);
  fireEvent.click(screen.getByRole('button', { name: '10s' }));
  const input = screen.getByRole('spinbutton', { name: 'node.aiVideo.duration' });
  expect(input.getAttribute('min')).toBe('5');
  expect(input.getAttribute('max')).toBe('15');
  fireEvent.change(input, { target: { value: '' } });
  expect(screen.getByRole('spinbutton').getAttribute('value')).toBe('');
  fireEvent.change(input, { target: { value: '12' } });
  expect(changed.mock.lastCall?.[0].duration).toBe('12');
  expect(screen.getByRole('spinbutton').getAttribute('value')).toBe('12');
});

it('uses the declared minimum without a default, and preserves fractional durations in numeric modes', () => {
  const numeric = entry(false);
  expect(resolveVideoModelConfig([numeric])?.duration).toBe('5');
  numeric.modes![0].params[0].step = 0.5;
  const current = { entryId: numeric.id, duration: '7.5', resolution: '' };
  expect(resolveVideoModelConfig([numeric], current)?.duration).toBe('7.5');
  expect(pickVideoModelConfig(numeric, { ...current, duration: '99' }).duration).toBe('5');
});
