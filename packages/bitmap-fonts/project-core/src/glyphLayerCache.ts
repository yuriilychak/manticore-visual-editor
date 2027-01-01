import { CompositeGlyphLayer, type ExportProjectData } from '@snowb/export-core';
import {
  buildEditorFontBinary,
  type ComposeFont,
  decodeKerningDirectory,
  decodeMetricDirectory,
  encodeKerningDirectory,
  encodeMetricDirectory,
  isValidGlyphBinary
} from '@snowb/export-core/compositor';
import { getAtlasNames, getAtlasPageByLetter, type GlyphGroup } from '@snowb/export-core/glyphGroups';

import { atlasKeyInputs, packedAtlasKeys, RECOMPUTE_PLACEMENT, restoreAtlasDirectory } from './atlasUtils';
import type { AtlasRestoreMode, PackedAtlasFamily, StoredGlyphLayerCache } from './types';

// Each operation binds its own snapshot, including across asynchronous save and restore.
export class GlyphLayerCache {
  readonly #compose?: ComposeFont;
  constructor(
    readonly data: StoredGlyphLayerCache,
    compose?: ComposeFont
  ) {
    this.#compose = compose;
  }

  #matchesAtlas(base: ExportProjectData, groups: GlyphGroup[], baked: boolean, mode: AtlasRestoreMode) {
    const packed = this.data.packed;
    if (!packed || packed.placementKey !== packed.placementKey >>> 0) return false;
    const inputs = atlasKeyInputs(base, groups, baked);
    const { key, placementKey } = packedAtlasKeys(
      inputs,
      mode === 'generation' ? packed.placementKey : RECOMPUTE_PLACEMENT
    );
    return packed.key === key && packed.placementKey === placementKey;
  }

  #fontDirectory(base: ExportProjectData, groups: GlyphGroup[], baked: boolean) {
    const size = base.outputFont?.size ?? base.style.font.size;
    return buildEditorFontBinary(
      {
        composit: !baked,
        size,
        sizeRange: base.outputFont?.sizeRange ?? [size, size],
        levels: this.data.levels,
        groups,
        letters: base.glyphList.map(({ letter }) => letter)
      },
      this.#compose
    );
  }

  async capturePackedAtlas(
    family: PackedAtlasFamily,
    base: ExportProjectData,
    groups: GlyphGroup[],
    baked: boolean,
    ownership: 'copy' | 'borrow' = 'copy'
  ): Promise<void> {
    const cache = this.data;
    cache.imageBinaries = family.imageBinaries ?? [];
    cache.textBinaries = family.textBinaries ?? [];
    if (family.levels?.every((level) => level.runtimeMetrics))
      cache.metricBinary = family.metricBinary ?? (await encodeMetricDirectory(family.levels, this.#compose));
    if (family.kerningByFirst)
      cache.kerningBinary =
        family.kerningBinary ??
        (await encodeKerningDirectory(
          family.kerningByFirst,
          base.outputFont?.size ?? base.style.font.size,
          this.#compose
        ));
    cache.fontBinary = await this.#fontDirectory(base, groups, baked);
    cache.packed = {
      filledImageStrokes: !baked,
      ...packedAtlasKeys(atlasKeyInputs(base, groups, baked), RECOMPUTE_PLACEMENT),
      names: [...family.atlasNames],
      pages: family.atlases.map(({ width, height }, index) => {
        const pixels = family.atlasPixels[index];
        if (pixels?.length !== width * height * 4) throw new Error('Invalid font atlas snapshot.');
        return { width, height, pixels: ownership === 'borrow' ? pixels : pixels.slice() };
      })
    };
    cache.packed.directory = family.previewDirectory;
    cache.tints = [];
    for (const level of cache.levels) for (const glyph of level.glyphs) glyph.effects = [];
  }

  /** Old caches copied pre-packing layer coordinates into the saved runtime records. */
  get hasInvalidCompositePlacements(): boolean {
    return this.data.levels.some((level) =>
      level.glyphs.some((glyph) =>
        glyph.effects.some(([, layers]) =>
          layers.some(
            (layer) =>
              layer.width > 0 &&
              layer.height > 0 &&
              (!Number.isInteger(layer.x) || !Number.isInteger(layer.y) || layer.x < 1 || layer.y < 1)
          )
        )
      )
    );
  }

  isUsable(sizes: number[], base: ExportProjectData): boolean {
    const cache = this.data;
    return (
      cache.version === 3 &&
      Array.isArray(cache.sizes) &&
      Array.isArray(cache.levels) &&
      Array.isArray(cache.tints) &&
      cache.sizes.length === sizes.length &&
      cache.sizes.every((size, index) => size === sizes[index]) &&
      cache.levels.length === sizes.length &&
      cache.levels.every(
        (level) =>
          Array.isArray(level.glyphs) &&
          level.glyphs.length === base.glyphList.length &&
          level.glyphs.every((glyph, index) => glyph.letter === base.glyphList[index].letter)
      )
    );
  }

  canReuse(sizes: number[], base: ExportProjectData, groups: GlyphGroup[], baked: boolean): boolean {
    return (
      this.isUsable(sizes, base) &&
      this.#matchesAtlas(base, groups, baked, 'edit') &&
      (baked || !this.hasInvalidCompositePlacements)
    );
  }

  // A generation-only editor has no live canvas coordinates. Compare the saved
  // project inputs and validate the packed coordinates against their own pages.
  restoreForGeneration(base: ExportProjectData, sizes: number[], groups: GlyphGroup[], baked: boolean) {
    return this.#generation(base, sizes, groups, baked, true);
  }

  /** Called only on a private decoded project. No display surfaces escape. */
  async restoreForExport(base: ExportProjectData, sizes: number[], groups: GlyphGroup[], baked: boolean) {
    const { levels, previewDirectory, atlasPixels } = await this.#generation(base, sizes, groups, baked, false);
    const atlases = this.data.packed!.pages.map(({ width, height }) => ({ width, height }));
    return { levels, previewDirectory, atlasPixels, atlases };
  }

  async #generation(base: ExportProjectData, sizes: number[], groups: GlyphGroup[], baked: boolean, display: boolean) {
    const { packed } = this.data;
    if (!this.isUsable(sizes, base) || !packed)
      throw new Error('Open and save the bitmap font to create a current atlas snapshot.');
    const restored = await this.#restore(base, groups, baked, 'generation', display);
    const pages = getAtlasPageByLetter(groups);
    for (const [index, level] of restored.levels.entries()) {
      if (level.outputFont?.size !== sizes[index]) throw new Error('Invalid saved font size.');
      for (const glyph of level.glyphList) {
        const page = packed.pages[pages.get(glyph.letter) ?? 0];
        const quads = glyph.effects
          ? [...glyph.effects.values()].flat()
          : glyph.width && glyph.height
            ? [
                {
                  x: glyph.x + level.layout.padding,
                  y: glyph.y + level.layout.padding,
                  width: glyph.width,
                  height: glyph.height,
                  xOffset: 0,
                  yOffset: 0
                }
              ]
            : [];
        for (const { x, y, width, height, xOffset, yOffset } of quads) {
          if (
            !page ||
            ![x, y, width, height].every(Number.isInteger) ||
            !Number.isFinite(xOffset) ||
            !Number.isFinite(yOffset) ||
            width < 1 ||
            height < 1 ||
            x < 1 ||
            y < 1 ||
            x + width >= page.width ||
            y + height >= page.height
          )
            throw new Error(`Invalid saved atlas placement for ${glyph.letter}.`);
        }
      }
    }
    return restored;
  }

  async restore(base: ExportProjectData, groups: GlyphGroup[], baked: boolean) {
    return this.#restore(base, groups, baked, 'edit');
  }

  async #restore(
    base: ExportProjectData,
    groups: GlyphGroup[],
    baked: boolean,
    mode: AtlasRestoreMode,
    display = true
  ) {
    const cache = this.data;
    if (cache.version !== 3) throw new Error('Unsupported bitmap font cache format');
    if (!baked && this.hasInvalidCompositePlacements)
      throw new Error('The saved bitmap font has unpositioned composite layers. Rebuild and save the atlas.');
    if (!this.#matchesAtlas(base, groups, baked, mode))
      throw new Error('The saved bitmap font atlas is missing or does not match the project.');
    if (cache.fontBinary !== undefined) {
      const expected = await this.#fontDirectory(base, groups, baked);
      const stored = cache.fontBinary;
      if (
        !(stored instanceof Uint8Array) ||
        stored.length !== expected.length ||
        expected.some((byte, i) => stored[i] !== byte)
      )
        throw new Error('The saved bitmap font directory does not match the project.');
    }
    for (const type of ['image', 'text'] as const) {
      const letters = new Set(
        base.glyphList.filter((glyph) => (glyph.type ?? 'text') === type).map((glyph) => glyph.letter)
      );
      const binaries = type === 'image' ? cache.imageBinaries : cache.textBinaries;
      const compose = this.#compose;
      const invalid = (letter: string) => new Error(`Invalid saved ${type} glyph for ${letter}.`);
      const pending: Uint8Array[] = [];
      const names: string[] = [];
      let size = 0;
      const flush = async () => {
        if (!compose || !pending.length) return;
        const results = await compose('validateGlyph', pending);
        for (const [i, letter] of names.entries()) if (results[i]?.[0] !== 1) throw invalid(letter);
        pending.length = names.length = size = 0;
      };
      for (const [letter, binary] of binaries ?? []) {
        if (
          !letters.delete(letter) ||
          !(binary instanceof Uint8Array) ||
          Array.from(letter).length !== 1 ||
          cache.levels.length > 64
        )
          throw invalid(letter);
        if (!compose) {
          if (!(await isValidGlyphBinary(binary, letter, cache.levels.length, type))) throw invalid(letter);
          continue;
        }
        // Keep each IPC batch bounded even for large multi-level image glyphs.
        if (pending.length === 128 || size + binary.length + 6 > 16 * 1024 * 1024) await flush();
        const request = new Uint8Array(6 + binary.length);
        new DataView(request.buffer).setUint32(0, letter.codePointAt(0)!, true);
        request[4] = cache.levels.length;
        request[5] = type === 'image' ? 1 : 2;
        request.set(binary, 6);
        pending.push(request);
        names.push(letter);
        size += request.length;
      }
      await flush();
    }
    const packed = cache.packed;
    if (
      !packed ||
      packed.names.length !== packed.pages.length ||
      packed.names.length !== getAtlasNames(groups).length ||
      !packed.names.every((name, index) => name === getAtlasNames(groups)[index]) ||
      !packed.pages.every(
        (page) =>
          Number.isInteger(page.width) &&
          Number.isInteger(page.height) &&
          page.width > 0 &&
          page.width <= 4096 &&
          page.height <= 4096 &&
          page.height > 0 &&
          page.pixels instanceof Uint8Array &&
          page.pixels.length === page.width * page.height * 4
      )
    )
      throw new Error('The saved bitmap font atlas is missing or does not match the project.');
    if (!(packed.directory instanceof Uint8Array)) throw new Error('Missing saved atlas placement directory');
    if (cache.tints.length || cache.levels.some((level) => level.glyphs.some((glyph) => glyph.effects.length)))
      throw new Error('Unexpected duplicate saved atlas placements');
    const restored = await restoreAtlasDirectory(cache, groups, baked, this.#compose);
    const tints = new Map(restored.tints.map(([effect, colors]) => [effect, new Map(colors)]));
    const atlases = display
      ? packed.pages.map((page) => {
          const canvas = new OffscreenCanvas(page.width, page.height);
          const context = canvas.getContext('2d');
          if (!context) throw new Error('Could not restore the saved font atlas preview.');
          const image = context.createImageData(page.width, page.height);
          image.data.set(page.pixels);
          context.putImageData(image, 0, 0);
          return canvas;
        })
      : [];
    const levels: ExportProjectData[] = restored.levels.map((level) => ({
      ...base,
      outputFont: { size: level.size, lineHeight: level.lineHeight },
      style: {
        font: { ...base.style.font, size: level.fontSize, top: level.fontTop, alphabetic: level.fontAlphabetic }
      },
      glyphFonts: base.glyphFonts?.map((font, index) => ({ ...font, size: level.glyphFontSizes[index] ?? font.size })),
      layout: { ...level.layout },
      globalAdjustMetric: { ...level.globalAdjustMetric },
      glyphList: level.glyphs.map(({ effects, ...glyph }) => ({
        ...glyph,
        effects: baked
          ? undefined
          : new Map(effects.map(([effect, layers]) => [effect, layers.map((layer) => new CompositeGlyphLayer(layer))]))
      })),
      packCanvases: display ? atlases : null
    }));
    return {
      atlas: atlases[0],
      atlases,
      previewDirectory: packed.directory.slice(),
      metricBinary: restored.metricBinary?.slice(),
      kerningBinary: restored.kerningBinary?.slice(),
      atlasPixels: packed.pages.map(({ pixels }) => pixels),
      atlasNames: packed.names,
      levels:
        restored.metricBinary === undefined
          ? levels
          : await decodeMetricDirectory(restored.metricBinary, levels, this.#compose),
      tints,
      imageBinaries: restored.imageBinaries,
      textBinaries: restored.textBinaries,
      kerningByFirst:
        restored.kerningBinary === undefined
          ? undefined
          : await decodeKerningDirectory(
              restored.kerningBinary,
              base.outputFont?.size ?? base.style.font.size,
              this.#compose
            )
    };
  }
}
