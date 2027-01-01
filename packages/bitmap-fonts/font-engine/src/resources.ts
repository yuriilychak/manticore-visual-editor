import { PageCache } from './atlasPageCache';
import { FontWorkerPool } from './FontWorkerPool';
import { GlyphCaches } from './glyphReuse';
import { ImageGlyphCache } from './imageGlyphCache';
import { ImageGlyphRenderer } from './imageGlyphEffects';
import { PatternRaster } from './patternRaster';
import type { CachedGroupRender, GroupRender, JoinedGlyph, NativeFonts, Resources } from './types';
import { characterChunks, prepareFont, workerBudget } from './utils';
import { WorkerKerning } from './workerKerning';

export class FontResources implements Resources {
  readonly #caches = new GlyphCaches();
  #baseGroupRenders = new Map<string, CachedGroupRender>();

  readonly compose: Resources['compose'];
  readonly capacity: number;
  readonly pool: FontWorkerPool;
  readonly patternRaster = new PatternRaster();
  readonly pages: PageCache;
  readonly sourcePairs: Resources['sourcePairs'];
  readonly joined = new WeakMap<Uint8Array, JoinedGlyph>();
  readonly textRecords = this.#caches.textRecords;
  readonly getPatternImage: Resources['getPatternImage'];
  readonly renderImage: Resources['renderImage'];
  readonly imagePreview: Resources['imagePreview'];

  constructor(getPatternImage: Resources['getPatternImage'], native?: NativeFonts) {
    const capacity = workerBudget(typeof navigator === 'undefined' ? undefined : navigator.hardwareConcurrency);
    this.compose = native?.compose;
    this.capacity = native ? Math.min(4, capacity) : capacity;
    this.pool = FontWorkerPool.create(this.capacity, native);
    this.pages = new PageCache(this.pool);
    this.sourcePairs = new WorkerKerning(this.pool, this.capacity).sourcePairs;
    this.getPatternImage = getPatternImage;
    this.renderImage = new ImageGlyphRenderer(this.pool, getPatternImage, this.patternRaster).render;
    this.imagePreview = new ImageGlyphCache(this.renderImage, getPatternImage).getPreview;
  }

  readonly prepareFont: Resources['prepareFont'] = (config) => prepareFont(this.pool, config);
  readonly characterChunks: Resources['characterChunks'] = (letters, size) =>
    characterChunks(letters, size, this.capacity);

  readonly measure: Resources['measure'] = async (groups, text, fontFor, scale, signal, changedGroups) => {
    const spaceIsAssigned = groups.some((group) => group.text.includes(' '));
    const plans =
      groups.length > 0
        ? groups.map((group, index) => ({
            group,
            letters: Array.from(new Set(`${index === 0 && !spaceIsAssigned ? ' ' : ''}${group.text}`))
          }))
        : [{ group: undefined, letters: Array.from(new Set(` ${text}`)) }];
    const glyphs: GroupRender = new Map();
    const nextGroupRenders = new Map<string, CachedGroupRender>();

    for (const { group, letters } of plans) {
      if (letters.length === 0) continue;
      const key = group?.name ?? '';
      const letterKey = letters.join('');
      const cached =
        scale === 1 && changedGroups && !changedGroups.has(key) ? this.#baseGroupRenders.get(key) : undefined;
      let result = cached?.letters === letterKey ? cached.render : undefined;
      if (!result) {
        const font = await this.prepareFont(fontFor(group));
        result = await this.#caches.measurements.render(this.characterChunks(letters, font.size), { font }, (chunk) =>
          this.pool.run('measure', { ...chunk, font }, signal)
        );
      }
      if (signal?.aborted) throw new DOMException('Rendering cancelled', 'AbortError');
      for (const [letter, glyph] of result) glyphs.set(letter, glyph);
      if (scale === 1) nextGroupRenders.set(key, { letters: letterKey, render: result });
    }

    if (scale === 1 && !signal?.aborted) this.#baseGroupRenders = nextGroupRenders;
    return { glyphs };
  };
}
