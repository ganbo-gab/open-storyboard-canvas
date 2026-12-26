import type { JobRef } from '../runtime/types';

function referenceHost(source: string): string | undefined {
  try {
    const url = new URL(source);
    if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password) return undefined;
    const host = url.hostname.toLowerCase().replace(/\.$/, '').replace(/^\[|\]$/g, '');
    // Tauri asset.localhost is only readable inside the WebView, even for local providers.
    if (host.endsWith('.localhost')) return undefined;
    return host;
  } catch { return undefined; }
}
function ipv4(host: string): number[] | undefined {
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return host.split('.').map(Number);
  const mapped = /^::ffff:([0-9a-f]+):([0-9a-f]+)$/.exec(host);
  if (!mapped) return undefined;
  const high = parseInt(mapped[1], 16); const low = parseInt(mapped[2], 16);
  return [high >> 8, high & 255, low >> 8, low & 255];
}
function localHost(host: string): boolean {
  const v4 = ipv4(host);
  if (v4) {
    const [a, b] = v4;
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127)
      || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  }
  if (host.includes(':')) return host === '::' || host === '::1' || /^(?:f[cd]|fe[89ab]|ff)/i.test(host);
  return !host.includes('.') || /\.(?:local|lan|internal|home\.arpa)$/.test(host);
}
function loopbackHost(host: string): boolean {
  return host === 'localhost' || host === '::1' || ipv4(host)?.[0] === 127;
}
export function isPublicReferenceUrl(source: string): boolean {
  const host = referenceHost(source);
  return host !== undefined && !localHost(host);
}
/** A genuinely local provider may read local network URLs. Never forward a
 * private URL just because it looks like HTTP to an ordinary cloud endpoint. */
export function isReferenceUrlForChannel(source: string, baseUrl?: string): boolean {
  if (isPublicReferenceUrl(source)) return true;
  const host = referenceHost(source);
  const provider = baseUrl ? referenceHost(baseUrl) : undefined;
  return Boolean(host && provider && localHost(provider)
    && (loopbackHost(host) ? loopbackHost(provider) : localHost(host)));
}

export class ReferenceNeedsPublicUrlError extends Error {
  readonly code = 'reference.needsPublicUrl';
  readonly slotKey: string;
  /** Only image slots can be offered to the configured image host. */
  readonly slotKind: JobRef['kind'];
  constructor(ref: Pick<JobRef, 'slot' | 'kind'>, readonly referenceCount?: number) {
    const slot = ref.slot ?? ref.kind;
    super(ref.kind === 'image' ? `参考槽位 ${slot} 需要上游可访问的 HTTP(S) 图片 URL。请上传到已配置图床或提供公开链接。` : `参考槽位 ${slot} 的${ref.kind === 'video' ? '视频' : '音频'}需要上游可访问的 HTTP(S) URL；图床仅支持图片，请替换为可访问的媒体链接。`);
    this.name = 'ReferenceNeedsPublicUrlError';
    this.slotKey = slot;
    this.slotKind = ref.kind;
  }
}

export interface ReferenceUrlFailure {
  slotKey: string;
  /** Absent on records persisted before the kind was carried; such failures offer no upload. */
  slotKind?: JobRef['kind'];
  referenceCount?: number;
}

function isSlotKind(value: unknown): value is JobRef['kind'] {
  return value === 'image' || value === 'video' || value === 'audio';
}

/** Reads the failure structurally: the thrown value may come through a gateway that re-wraps classes. */
export function referenceUrlFailureOf(error: unknown): ReferenceUrlFailure | null {
  if (!error || typeof error !== 'object' || !('code' in error) || error.code !== 'reference.needsPublicUrl') return null;
  if (!('slotKey' in error) || typeof error.slotKey !== 'string') return null;
  const slotKind = 'slotKind' in error && isSlotKind(error.slotKind) ? error.slotKind : undefined;
  const referenceCount = 'referenceCount' in error && typeof error.referenceCount === 'number' && Number.isInteger(error.referenceCount) && error.referenceCount > 0 ? error.referenceCount : undefined;
  return { slotKey: error.slotKey, ...(slotKind ? { slotKind } : {}), ...(referenceCount !== undefined ? { referenceCount } : {}) };
}
