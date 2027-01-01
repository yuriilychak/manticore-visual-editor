import type { KerningGroup } from '@snowb/export-core';

import type { IFontWorkerPool, KerningSource, Rows } from './types';

export class WorkerKerning {
  static readonly #MAX_ENTRIES_PER_FONT = 32;
  static readonly #TARGET_PAIRS_PER_JOB = 8192;

  readonly #pool: IFontWorkerPool;
  readonly #capacity: number;
  readonly #cache = new WeakMap<ArrayBuffer, Map<string, Rows>>();

  constructor(pool: IFontWorkerPool, capacity: number) {
    this.#pool = pool;
    this.#capacity = capacity;
  }

  readonly sourcePairs = (
    source: KerningSource,
    { text, size, variationSettings }: Omit<KerningGroup, 'font'>
  ): Rows => {
    let entries = this.#cache.get(source.font);
    if (!entries) {
      entries = new Map<string, Rows>();
      this.#cache.set(source.font, entries);
    }

    const axes = { ...variationSettings };
    const key = JSON.stringify([text, size, axes]);
    const cached = entries.get(key);
    if (cached) return cached;

    const pending = this.#computeRows(source, text, size, axes);
    if (entries.size >= WorkerKerning.#MAX_ENTRIES_PER_FONT) entries.delete(entries.keys().next().value!);
    entries.set(key, pending);
    void pending.catch(() => {
      if (entries.get(key) === pending) entries.delete(key);
    });
    return pending;
  };

  async #computeRows(
    source: KerningSource,
    text: string,
    size: number,
    variationSettings: Record<string, number>
  ): Rows {
    const id =
      source.opentype && 'nativeId' in source.opentype
        ? source.opentype.nativeId
        : await this.#pool.register(source.font, source.family);
    const length = Array.from(text).length;
    // Bound the work between opportunities to service a preview frame.
    const jobs = Math.ceil((length * length) / WorkerKerning.#TARGET_PAIRS_PER_JOB);
    const count = Math.min(length, Math.max(this.#capacity, jobs));
    // Each row visits all right-hand glyphs, including those assigned to other slots.
    const parts = await Promise.all(
      Array.from({ length: count }, (_, i) =>
        this.#pool.run('kerning', {
          id,
          text,
          size,
          variationSettings,
          start: Math.floor((i * length) / count),
          end: Math.floor(((i + 1) * length) / count)
        })
      )
    );
    return parts.flatMap((part) => part.pairs);
  }
}
