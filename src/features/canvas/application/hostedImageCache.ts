import { z } from 'zod';
import { readWorkspaceRecord, writeWorkspaceRecord } from '@/features/assets/application/assetMediaStorage';
import { isPublicReferenceUrl } from '@/features/channels/domain/referenceErrors';

const KEY = 'hosted-reference-images-v1';
const LIFETIME = 24 * 60 * 60 * 1000;
const recordsSchema = z.array(z.object({ key: z.string(), url: z.string().refine(isPublicReferenceUrl), expiresAt: z.number().finite() }).strict()).max(200);
const pending = new Map<string, Promise<string>>();
const remembered = new Map<string, { url: string; expiresAt: number } | null>();
let writes = Promise.resolve();

export async function clearHostedImageCache(): Promise<void> {
  await Promise.allSettled([...pending.values()]);
  const clear = writes.then(() => writeWorkspaceRecord('documents', KEY, []));
  writes = clear.catch(() => {});
  remembered.clear();
  await clear;
}

function cacheable(url: string): boolean {
  try {
    // Query strings and fragments can contain short-lived signatures, opaque
    // policy tokens or expiry values under arbitrary vendor-specific names.
    const parsed = new URL(url);
    return isPublicReferenceUrl(url) && !parsed.search && !parsed.hash;
  } catch { return false; }
}
async function readRecords() {
  try {
    const raw = await readWorkspaceRecord<unknown>('documents', KEY);
    if (raw === undefined) return [];
    const parsed = recordsSchema.safeParse(raw);
    return parsed.success ? parsed.data.filter(record => record.expiresAt > Date.now() && cacheable(record.url)) : [];
  } catch { return []; } // Cache is optional; it must not make a healthy upload fail.
}

/** Content and host configuration are hashed; no image bytes or credentials are retained. */
export async function reuseHostedImage(identity: string, upload: () => Promise<string>, force = false): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(identity));
  const key = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  const existing = pending.get(key);
  if (existing) {
    if (!force) return existing;
    // An explicit refresh must not reuse the old cached success.
    await existing.catch(() => undefined);
    if (pending.get(key) === existing) pending.delete(key);
  }
  const work = (async () => {
    await writes;
    if (!force) {
      const memory = remembered.get(key);
      const cached = memory === null ? undefined : memory && memory.expiresAt > Date.now() ? memory : (await readRecords()).find(record => record.key === key);
      if (cached) return cached.url;
    }
    const url = await upload();
    const value = cacheable(url) ? { url, expiresAt: Date.now() + LIFETIME } : null;
    // Prefer fresh same-session results if persistence fails. A noncacheable
    // refresh must also supersede any previously persisted older URL.
    remembered.delete(key); remembered.set(key, value);
    if (remembered.size > 200) remembered.delete(remembered.keys().next().value!);
    const nextWrite = writes.then(async () => {
      const records = (await readRecords()).filter(record => record.key !== key);
      await writeWorkspaceRecord('documents', KEY, value ? [...records.slice(-199), { key, ...value }] : records);
    });
    writes = nextWrite.catch(() => {});
    await writes;
    return url;
  })();
  pending.set(key, work);
  try { return await work; } finally { if (pending.get(key) === work) pending.delete(key); }
}
