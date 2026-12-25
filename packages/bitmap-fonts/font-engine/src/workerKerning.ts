import type { KerningGroup, sourceKerningRows } from '@snowb/export-core';

import type { FontWorkerPool } from './FontWorkerPool';

type Rows = Promise<ReturnType<typeof sourceKerningRows>>;
export function createKerning(pool: FontWorkerPool, fontWorkerCount: number) {
  const cache = new WeakMap<ArrayBuffer, Map<string, Rows>>();
  return function sourcePairs(
    source: { font: ArrayBuffer; family: string },
    { text, size, variationSettings }: Omit<KerningGroup, 'font'>
  ): Rows {
    const bytes = source.font;
    const entries = cache.get(bytes) ?? new Map<string, Rows>();
    cache.set(bytes, entries);
    const axes = { ...variationSettings };
    const key = JSON.stringify([text, size, axes]);
    const cached = entries.get(key);
    if (cached) return cached;
    const pending = pool.register(bytes, source.family).then(async (id) => {
      const length = Array.from(text).length;
      // Bound the work between opportunities to service a preview frame.
      const count = Math.min(length, Math.max(fontWorkerCount, Math.ceil((length * length) / 8192)));
      // Each row visits all right-hand glyphs, including those assigned to other slots.
      const parts = await Promise.all(
        Array.from({ length: count }, (_, i) =>
          pool.run('kerning', {
            id,
            text,
            size,
            variationSettings: axes,
            start: Math.floor((i * length) / count),
            end: Math.floor(((i + 1) * length) / count)
          })
        )
      );
      return parts.flatMap((part) => part.pairs);
    });
    if (entries.size >= 32) entries.delete(entries.keys().next().value!);
    entries.set(key, pending);
    void pending.catch(() => {
      if (entries.get(key) === pending) entries.delete(key);
    });
    return pending;
  };
}
