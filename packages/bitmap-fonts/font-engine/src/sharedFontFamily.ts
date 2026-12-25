import { type ExportProjectData, getRuntimeKerningWithRust } from '@snowb/export-core';
import { atlasDirectory } from '@snowb/export-core/atlasDirectory';
import {
  calculateRuntimeGlyphMetrics,
  encodeKerningDirectory,
  encodeMetricDirectory
} from '@snowb/export-core/compositor-wasm';
import { getAtlasPageByLetter, type GlyphGroup } from '@snowb/export-core/glyphGroups';
import { type GlyphLayerCache, glyphLayerCache, type StoredGlyphLayerCache } from '@snowb/project-core';
import { prepareAtlasPage } from 'atlas-output-pipeline';
import type { TextureAtlasSprite } from 'texture-atlas-clusterizer';

import { buildFontFamily } from './buildFontFamily';
import type { CanvasSource, GenerationInput, Operation } from './contracts';
import type { Resources } from './resources';

type Build = Awaited<ReturnType<typeof buildFontFamily>>;
type FontFamily = Build & {
  metricBinary: Uint8Array;
  kerningBinary: Uint8Array;
  previewDirectory: Uint8Array;
  kerningByFirst: Awaited<ReturnType<typeof getRuntimeKerningWithRust>>;
};

export function createFamilies(resources: Resources) {
  let restored: GlyphLayerCache | null = null;
  async function withRuntimeMetrics(
    family: Build & { previewDirectory: Uint8Array },
    project: ExportProjectData,
    input: GenerationInput
  ): Promise<FontFamily> {
    const baseSize = project.outputFont?.size ?? project.style.font.size;
    const base = family.levels.find((level) => level.outputFont?.size === baseSize);
    if (!base) throw new Error('Missing base font size');
    const kerningByFirst =
      ('kerningByFirst' in family ? family.kerningByFirst : undefined) ??
      (await getRuntimeKerningWithRust(base, ({ font, ...group }) => {
        const source = input.style.font.fonts.find((item) => item.opentype === font);
        if (!source) throw new Error('Missing bitmap font kerning source');
        return resources.sourcePairs(source, group);
      }));
    const kerningBinary =
      'kerningBinary' in family && family.kerningBinary instanceof Uint8Array
        ? family.kerningBinary
        : await encodeKerningDirectory(kerningByFirst, baseSize);
    const pairs = new Map(
      Array.from(kerningByFirst, ([first, outgoing]) => [
        first,
        new Map(outgoing.map(({ target, amount }) => [target, amount]))
      ])
    );
    const runtimeKerning = { baseSize, pairs };
    if (family.levels.every((level) => level.runtimeMetrics)) {
      return {
        ...family,
        kerningBinary,
        metricBinary:
          'metricBinary' in family && family.metricBinary instanceof Uint8Array
            ? family.metricBinary
            : await encodeMetricDirectory(family.levels),
        kerningByFirst,
        levels: family.levels.map((level) => ({ ...level, runtimeKerning }))
      };
    }
    const records = family.levels.flatMap((level) => level.glyphList.map((glyph) => ({ level, glyph })));
    const metrics: Awaited<ReturnType<typeof calculateRuntimeGlyphMetrics>> = [];
    // The metrics ABI accepts up to 65535 glyphs per call across all sizes.
    for (let start = 0; start < records.length; start += 65535) {
      const batch = await calculateRuntimeGlyphMetrics(records.slice(start, start + 65535));
      for (const metric of batch) metrics.push(metric);
    }
    let cursor = 0;
    const levels = family.levels.map((level) => {
      const runtimeMetrics = new Map(level.glyphList.map((glyph) => [glyph.letter, metrics[cursor++]]));
      return { ...level, runtimeKerning, runtimeMetrics };
    });
    return { ...family, kerningBinary, metricBinary: await encodeMetricDirectory(levels), kerningByFirst, levels };
  }
  type Reuse = { atlases: CanvasSource[]; pages: ReadonlySet<number> };

  interface Snapshot {
    key: string;
    sources: CanvasSource[];
    result: Promise<FontFamily>;
  }

  let snapshot: Snapshot | null = null;

  async function finishAtlasPages(family: Build, groups: GlyphGroup[]): Promise<Build> {
    if ('marginsApplied' in family && family.marginsApplied) return family;
    const pageByLetter = getAtlasPageByLetter(groups);
    const { createTextureAtlasClusterizer } = await import('texture-atlas-clusterizer');
    const clusterizer = await createTextureAtlasClusterizer();
    try {
      const pages = await Promise.all(
        family.atlases.map(async (atlas, page) => {
          if (resources.pages.hasFinishedPage(atlas)) return { canvas: atlas, pixels: family.atlasPixels[page] };
          const canvas = new OffscreenCanvas(Math.max(4, atlas.width), Math.max(4, atlas.height));
          const context = canvas.getContext('2d');
          if (!context) throw new Error('Could not prepare the font atlas preview.');
          // Reading the display canvas back would quantize low-alpha colors.
          const source = family.atlasPixels[page];
          if (!source || source.length !== atlas.width * atlas.height * 4)
            throw new Error('Invalid bitmap font atlas pixels');
          const pixels = context.createImageData(canvas.width, canvas.height);
          if (canvas.width === atlas.width) pixels.data.set(source);
          else
            for (let row = 0; row < atlas.height; row++) {
              const start = row * atlas.width * 4;
              pixels.data.set(source.subarray(start, start + atlas.width * 4), row * canvas.width * 4);
            }
          const sprites = new Map<string, TextureAtlasSprite>();
          for (const level of family.levels)
            for (const glyph of level.glyphList) {
              if ((pageByLetter.get(glyph.letter) ?? 0) !== page) continue;
              const quads = glyph.effects
                ? Array.from(glyph.effects.values()).flatMap((layers) =>
                    layers.map(({ x, y, width, height }) => ({ x, y, width, height }))
                  )
                : glyph.width && glyph.height
                  ? [
                      {
                        x: glyph.x + level.layout.padding,
                        y: glyph.y + level.layout.padding,
                        width: glyph.width,
                        height: glyph.height
                      }
                    ]
                  : [];
              for (const quad of quads)
                if (quad.width && quad.height)
                  sprites.set(`${quad.x}:${quad.y}:${quad.width}:${quad.height}`, { ...quad, scaleFix: false });
            }
          const bytes = new Uint8Array(pixels.data.buffer, pixels.data.byteOffset, pixels.data.length);
          await prepareAtlasPage(
            {
              pixels: bytes,
              width: canvas.width,
              height: canvas.height,
              marginsApplied: false,
              sprites: [...sprites.values()]
            },
            clusterizer
          );
          context.putImageData(pixels, 0, 0);
          resources.pages.rememberFinishedPage(atlas, canvas, bytes);
          return { canvas, pixels: bytes };
        })
      );
      const atlases = pages.map(({ canvas }) => canvas);
      return {
        ...family,
        levels: family.levels.map((level) => ({ ...level, packCanvases: atlases })),
        atlas: atlases[0],
        atlases,
        atlasPixels: pages.map(({ pixels }) => pixels)
      };
    } finally {
      clusterizer.terminate();
    }
  }

  function matchesSources(a: CanvasSource[], b: CanvasSource[]): boolean {
    return a.length === b.length && a.every((source, index) => source === b[index]);
  }

  function snapshotKey({ project, sizes, groups, output, style, projectId }: GenerationInput) {
    return JSON.stringify({
      projectId,
      name: project.name,
      sizes,
      composit: output.composit,
      output,
      groups,
      glyphs: project.glyphList,
      layout: { padding: project.layout.padding, spacing: project.layout.spacing },
      sourceRevision: project.sourceRevision,
      metric: project.globalAdjustMetric,
      fontSize: project.style.font.size,
      fontTop: project.style.font.top,
      fontAlphabetic: project.style.font.alphabetic,
      style: { ...style, font: { ...style.font, fonts: style.font.fonts.map(({ sourceIndex }) => sourceIndex) } }
    });
  }

  async function restore(cache: StoredGlyphLayerCache | null, input: GenerationInput): Promise<void> {
    const { project, sizes, groups, output } = input;
    const baked = !output.composit;
    if (cache && (!cache.kerningBinary || !cache.metricBinary))
      throw new Error('Missing saved bitmap font runtime directories.');
    const result = glyphLayerCache
      .from(cache)
      .restoreForGeneration(project, sizes, groups, baked)
      .then((family) => withRuntimeMetrics(family, project, input));
    const next = { key: snapshotKey(input), sources: [...(project.packCanvases ?? [])], result };
    snapshot = next;
    try {
      await result;
    } catch (error) {
      if (snapshot === next) snapshot = null;
      throw error;
    }
  }

  /** Generate consumes only the matching preview, including a build already in flight. */
  async function currentFamily(input: GenerationInput) {
    const { project } = input;
    const current = snapshot;
    if (!current || current.key !== snapshotKey(input) || !matchesSources(current.sources, project.packCanvases ?? []))
      throw new Error('Wait for the current bitmap font preview before generating.');
    const family = await current.result;
    if (snapshot !== current) throw new Error('The bitmap font preview changed during generation.');
    return family;
  }

  /** Share the in-flight or completed atlas build between preview, Save, and Generate. */
  function generate(input: GenerationInput, reuse?: Reuse, options?: Operation): Promise<FontFamily> {
    const { project, sizes, groups } = input;
    const key = snapshotKey(input);
    const sources = project.packCanvases ?? [];
    if (snapshot?.key === key && matchesSources(snapshot.sources, sources)) return snapshot.result;

    const baked = !input.output.composit;
    const cache = restored;
    restored = null;
    const result = buildFontFamily(project, sizes, input, resources, cache, reuse, options?.onProgress)
      .then((family) => finishAtlasPages(family, groups))
      .then(async (family) => {
        if ('previewDirectory' in family) return withRuntimeMetrics(family, project, input);
        const pages = family.atlases.map((canvas, i) => ({
          width: canvas.width,
          height: canvas.height,
          pixels: family.atlasPixels[i],
          placementData: resources.pages.pagePlacements(canvas)
        }));
        const previewDirectory = await atlasDirectory(family.levels, groups, baked, pages);
        return withRuntimeMetrics({ ...family, previewDirectory }, project, input);
      });
    const next = { key, sources: [...sources], result };
    snapshot = next;
    void result.catch(() => {
      if (snapshot === next) snapshot = null;
    });
    return result;
  }

  return {
    restore,
    generate,
    currentFamily,
    reset(cache: StoredGlyphLayerCache | null = null) {
      snapshot = null;
      restored = cache ? glyphLayerCache.from(cache) : null;
    }
  };
}
