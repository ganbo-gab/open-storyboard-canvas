import type { ParamSpec } from '@/features/channels/domain/profile';
import { resolveParamValue } from '@/features/channels/domain/template';
import type { VideoCatalogEntry } from './videoModelCatalog';

export function videoDurationParameter(entry: VideoCatalogEntry | undefined, modeId?: string): ParamSpec | undefined {
  if (!entry?.channelModelRef) return undefined;
  const mode = entry.modes?.find(candidate => candidate.mode.id === modeId) ?? entry.modes?.[0];
  return mode?.params.find(param => param.key === 'duration' || param.key === 'seconds');
}

export function validNumericDuration(param: ParamSpec, value: string | undefined): boolean {
  if (!value?.trim()) return false;
  try { resolveParamValue(param, Number(value)); return true; } catch { return false; }
}

/** A number declaration is a range, not an enum containing only its default. */
export function resolveVideoDuration(entry: VideoCatalogEntry, current?: string, modeId?: string): string {
  const param = videoDurationParameter(entry, modeId);
  if (param?.type === 'number') {
    // Keep a user's draft (including an empty/out-of-range input) visible. The
    // request validator must report invalid values instead of silently replacing them.
    if (current !== undefined) return current;
    const fallback = param.default ?? param.min;
    return typeof fallback === 'number' && validNumericDuration(param, String(fallback)) ? String(fallback) : '';
  }
  if (current && entry.supportedDurations.includes(current)) return current;
  if (entry.providerId === 'agnes' && entry.supportedDurations.includes('5')) return '5';
  return entry.supportedDurations[0] ?? (entry.channelModelRef ? '' : '4');
}
