import { type ExportProjectData, getRuntimeKerningWithRust, type KerningGroup } from '@snowb/export-core';
import { atlasDirectory } from '@snowb/export-core/atlasDirectory';
import {
  calculateRuntimeGlyphMetrics,
  encodeKerningDirectory,
  encodeMetricDirectory
} from '@snowb/export-core/compositor';
import { type GlyphLayerCache, glyphLayerCache, type StoredGlyphLayerCache } from '@snowb/project-core';

import { FontFamilyBuilder } from './FontFamilyBuilder';
import type {
  AtlasReuse,
  Build,
  CanvasSource,
  FontFamily,
  FontResource,
  GenerationInput,
  Operation,
  PreviewBuild,
  Resources,
  Snapshot
} from './types';

export class SharedFontFamily {
  readonly #resources: Resources;
  #restored: GlyphLayerCache | null = null;
  #snapshot: Snapshot | null = null;

  constructor(resources: Resources) {
    this.#resources = resources;
  }

  readonly reset = (cache: StoredGlyphLayerCache | null = null) => {
    this.#snapshot = null;
    this.#restored = cache ? glyphLayerCache.from(cache, this.#resources.compose) : null;
  };

  static #resolveKerning(group: KerningGroup, fonts: readonly FontResource[], sourcePairs: Resources['sourcePairs']) {
    for (const source of fonts) {
      if (source.opentype === group.font) return sourcePairs(source, group);
    }
    throw new Error('Missing bitmap font kerning source');
  }

  async #withRuntimeMetrics(
    family: PreviewBuild,
    project: ExportProjectData,
    input: GenerationInput
  ): Promise<FontFamily> {
    const baseSize = project.outputFont?.size ?? project.style.font.size;
    const base = family.levels.find((level) => level.outputFont?.size === baseSize);
    if (!base) throw new Error('Missing base font size');
    const kerningByFirst =
      ('kerningByFirst' in family ? family.kerningByFirst : undefined) ??
      (await getRuntimeKerningWithRust(
        base,
        (group) => SharedFontFamily.#resolveKerning(group, input.style.font.fonts, this.#resources.sourcePairs),
        this.#resources.compose
      ));
    const kerningBinary =
      'kerningBinary' in family && family.kerningBinary instanceof Uint8Array
        ? family.kerningBinary
        : await encodeKerningDirectory(kerningByFirst, baseSize, this.#resources.compose);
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
            : await encodeMetricDirectory(family.levels, this.#resources.compose),
        kerningByFirst,
        levels: family.levels.map((level) => ({ ...level, runtimeKerning }))
      };
    }
    const records = family.levels.flatMap((level) => level.glyphList.map((glyph) => ({ level, glyph })));
    const metrics: Awaited<ReturnType<typeof calculateRuntimeGlyphMetrics>> = [];
    // The metrics ABI accepts up to 65535 glyphs per call across all sizes.
    for (let start = 0; start < records.length; start += 65535) {
      const batch = await calculateRuntimeGlyphMetrics(records.slice(start, start + 65535), this.#resources.compose);
      for (const metric of batch) metrics.push(metric);
    }
    let cursor = 0;
    const levels = family.levels.map((level) => {
      const runtimeMetrics = new Map(level.glyphList.map((glyph) => [glyph.letter, metrics[cursor++]]));
      return { ...level, runtimeKerning, runtimeMetrics };
    });
    return {
      ...family,
      kerningBinary,
      metricBinary: await encodeMetricDirectory(levels, this.#resources.compose),
      kerningByFirst,
      levels
    };
  }

  static #matchesSources(a: CanvasSource[], b: CanvasSource[]): boolean {
    return a.length === b.length && a.every((source, index) => source === b[index]);
  }

  static #snapshotKey({ project, sizes, groups, output, style, projectId }: GenerationInput) {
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

  readonly restore = async (cache: StoredGlyphLayerCache | null, input: GenerationInput): Promise<void> => {
    const { project, sizes, groups, output } = input;
    const baked = !output.composit;
    if (cache && (!cache.kerningBinary || !cache.metricBinary))
      throw new Error('Missing saved bitmap font runtime directories.');
    const result = glyphLayerCache
      .from(cache, this.#resources.compose)
      .restoreForGeneration(project, sizes, groups, baked)
      .then((family) => this.#withRuntimeMetrics(family, project, input));
    await this.#track({
      key: SharedFontFamily.#snapshotKey(input),
      sources: [...(project.packCanvases ?? [])],
      result
    });
  };

  /** Generate consumes only the matching preview, including a build already in flight. */
  readonly currentFamily = async (input: GenerationInput) => {
    const { project } = input;
    const current = this.#snapshot;
    if (
      !current ||
      current.key !== SharedFontFamily.#snapshotKey(input) ||
      !SharedFontFamily.#matchesSources(current.sources, project.packCanvases ?? [])
    )
      throw new Error('Wait for the current bitmap font preview before generating.');
    const family = await current.result;
    if (this.#snapshot !== current) throw new Error('The bitmap font preview changed during generation.');
    return family;
  };

  /** Share the in-flight or completed atlas build between preview, Save, and Generate. */
  generate(input: GenerationInput, reuse?: AtlasReuse, options?: Operation): Promise<FontFamily> {
    const { project, groups } = input;
    const key = SharedFontFamily.#snapshotKey(input);
    const sources = project.packCanvases ?? [];
    if (this.#snapshot?.key === key && SharedFontFamily.#matchesSources(this.#snapshot.sources, sources))
      return this.#snapshot.result;

    const baked = !input.output.composit;
    const cache = this.#restored;
    this.#restored = null;
    const builder = new FontFamilyBuilder(this.#resources, input, options?.onProgress);
    const result = builder.build(cache, reuse).then(async (family: Build) => {
      if ('previewDirectory' in family) return this.#withRuntimeMetrics(family, project, input);
      const pages = family.atlases.map((canvas, i) => ({
        width: canvas.width,
        height: canvas.height,
        pixels: family.atlasPixels[i],
        placementData: this.#resources.pages.pagePlacements(canvas)
      }));
      const previewDirectory = await atlasDirectory(family.levels, groups, baked, pages, this.#resources.compose);
      return this.#withRuntimeMetrics({ ...family, previewDirectory }, project, input);
    });
    return this.#track({ key, sources: [...sources], result });
  }

  #track(next: Snapshot) {
    this.#snapshot = next;
    void next.result.catch(() => {
      if (this.#snapshot === next) this.#snapshot = null;
    });
    return next.result;
  }
}
