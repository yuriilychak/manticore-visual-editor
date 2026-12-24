import type { JobInput, JobResult } from './fontJobs';
import type { CharacterChunk } from './fontRaster';

type Metrics = JobResult<'measure'> extends Map<string, infer T> ? T : never;
type RecordData = JobResult<'text'>[number];
type Cell<T> = { value: T | undefined };

const rasterIds = new WeakMap<Uint8Array, number>();
let nextId = 0;
function keyFor(name: string, value: unknown) {
  // Pattern pixels are immutable and shared by patternRaster. Compare colors by value.
  if (name !== 'raster' || !(value instanceof Uint8Array)) return value;
  let id = rasterIds.get(value);
  if (id === undefined) {
    id = ++nextId;
    rasterIds.set(value, id);
  }
  return id;
}

export class GlyphReuse<T> {
  readonly #styles = new Map<string, Map<string, Cell<T>>>();
  readonly #bytes = new WeakMap<Map<string, Cell<T>>, number>();
  #used = 0;
  #evict() {
    const key = this.#styles.keys().next().value!;
    this.#used -= this.#bytes.get(this.#styles.get(key)!) ?? 0;
    this.#styles.delete(key);
  }
  clear() {
    this.#styles.clear();
    this.#used = 0;
  }

  async render(
    chunks: Omit<CharacterChunk, 'font'>[],
    style: Omit<JobInput<'text'>, 'letters' | 'start' | 'end' | 'settings'> & {
      settings?: JobInput<'text'>['settings'];
    },
    run: (chunk: Omit<CharacterChunk, 'font'>) => Promise<Map<string, T>>
  ) {
    const key = JSON.stringify(style, keyFor);
    const cells = this.#styles.get(key) ?? new Map<string, Cell<T>>();
    // System-only fallback has no registered source identity.
    if (style.font.fonts.length) {
      this.#styles.delete(key);
      if (this.#styles.size >= 64) this.#evict();
      this.#styles.set(key, cells);
    }
    const result = new Map<string, T>();
    const tasks: Promise<void>[] = [];
    for (const { letters, start, end } of chunks) {
      // Grid shape and position affect antialiasing. Keep the full grid when only one cell changes.
      const cell = (i: number) => letters.length + ':' + i + ':' + letters[i];
      for (let i = start; i < end;) {
        const hit = cells.get(cell(i));
        if (hit) {
          if (hit.value !== undefined) result.set(letters[i], hit.value);
          i++;
          continue;
        }
        const first = i;
        while (i < end && !cells.has(cell(i))) i++;
        const last = i;
        tasks.push(
          run({ letters, start: first, end: last }).then((rendered) => {
            for (let pos = first; pos < last; pos++) {
              const letter = letters[pos];
              const value = rendered.get(letter);
              if (value !== undefined) result.set(letter, value);
              if (this.#styles.get(key) !== cells || cells.has(cell(pos))) continue;
              const cost =
                128 +
                (value && typeof value === 'object' && 'binary' in value && value.binary instanceof Uint8Array
                  ? value.binary.byteLength
                  : 0);
              this.#bytes.set(cells, (this.#bytes.get(cells) ?? 0) + cost);
              this.#used += cost;
              cells.set(cell(pos), { value });
              while (this.#used > 128 * 1024 * 1024) this.#evict();
            }
          })
        );
      }
    }
    await Promise.all(tasks);
    const ordered = new Map<string, T>();
    for (const { letters, start, end } of chunks)
      for (let i = start; i < end; i++) {
        const record = result.get(letters[i]);
        if (record !== undefined) ordered.set(letters[i], record);
      }
    return ordered;
  }
}

export const measurements = new GlyphReuse<Metrics>();
export const textRecords = new GlyphReuse<RecordData>();
