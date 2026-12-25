import type { GlyphGroup } from '@snowb/export-core/glyphGroups';
import type { FontRenderConfig } from '@snowb/font-renderer';

import { workerBudget } from './FontWorkerPool';
import { createPageCache } from './atlasPageCache';
import { characterChunks as split, prepareFont as prepare } from './fontChunks';
import type { JobResult } from './fontJobs';
import { GlyphCaches } from './glyphReuse';
import { createImageCache } from './imageGlyphCache';
import { createImageRenderer } from './imageGlyphEffects';
import { createPatternSettings } from './patternRaster';
import { createPool } from './workerFactory';
import { createKerning } from './workerKerning';

export function createResources(getPatternImage: (target: 'fill' | 'stroke') => HTMLImageElement | null) {
  const capacity = workerBudget(typeof navigator === 'undefined' ? undefined : navigator.hardwareConcurrency);
  const pool = createPool(capacity);
  const { measurements, textRecords } = new GlyphCaches();
  const patternSettings = createPatternSettings();
  const renderImage = createImageRenderer(pool, getPatternImage, patternSettings);
  const imagePreview = createImageCache(renderImage, getPatternImage);
  const pages = createPageCache(pool);
  const sourcePairs = createKerning(pool, capacity);
  const joined = new WeakMap<Uint8Array, { letter: string; records: Uint8Array[]; binary: Uint8Array }>();
  const prepareFont = (config: FontRenderConfig) => prepare(pool, config);
  const characterChunks = (letters: string[], size: number) => split(letters, size, capacity);
  type GroupRender = JobResult<'measure'>;
  let baseGroupRenders = new Map<string, { letters: string; render: GroupRender }>();
  async function measure(
    groups: GlyphGroup[],
    text: string,
    fontFor: (group?: GlyphGroup) => FontRenderConfig,
    scale: number,
    signal?: AbortSignal,
    changedGroups?: ReadonlySet<string>
  ) {
    const spaceIsAssigned = groups.some((group) => group.text.includes(' '));
    const plans =
      groups.length > 0
        ? groups.map((group, index) => ({
            group,
            letters: Array.from(new Set(`${index === 0 && !spaceIsAssigned ? ' ' : ''}${group.text}`))
          }))
        : [{ group: undefined, letters: Array.from(new Set(` ${text}`)) }];
    const glyphs: GroupRender = new Map();
    const nextGroupRenders = new Map<string, { letters: string; render: GroupRender }>();

    for (const { group, letters } of plans) {
      if (letters.length === 0) continue;
      const key = group?.name ?? '';
      const letterKey = letters.join('');
      const cached = scale === 1 && changedGroups && !changedGroups.has(key) ? baseGroupRenders.get(key) : undefined;
      let result = cached?.letters === letterKey ? cached.render : undefined;
      if (!result) {
        const font = await prepareFont(fontFor(group));
        result = await measurements.render(characterChunks(letters, font.size), { font }, (chunk) =>
          pool.run('measure', { ...chunk, font }, signal)
        );
      }
      if (signal?.aborted) throw new DOMException('Rendering cancelled', 'AbortError');
      for (const [letter, glyph] of result) glyphs.set(letter, glyph);
      if (scale === 1) nextGroupRenders.set(key, { letters: letterKey, render: result });
    }

    if (scale === 1 && !signal?.aborted) baseGroupRenders = nextGroupRenders;
    return { glyphs };
  }

  return {
    pool,
    capacity,
    measure,
    renderImage,
    imagePreview,
    patternSettings,
    getPatternImage,
    sourcePairs,
    pages,
    joined,
    prepareFont,
    characterChunks,
    textRecords
  };
}
export type Resources = ReturnType<typeof createResources>;
