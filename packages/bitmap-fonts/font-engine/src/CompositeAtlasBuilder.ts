import { CompositeGlyphLayer, type ExportGlyphData, type ExportProjectData } from '@snowb/export-core';
import { calculateRasterOrigins } from '@snowb/export-core/compositor';
import { getAtlasNames, getAtlasPageByLetter, type GlyphGroup } from '@snowb/export-core/glyphGroups';

import { MipAtlasBuilder } from './MipAtlasBuilder';
import { TextGlyphBuilder } from './TextGlyphBuilder';
import type {
  AtlasInput,
  AtlasReuse,
  Effects,
  ICompositeAtlasBuilder,
  ImageSource,
  JobResult,
  LevelPreviews,
  PageEntry,
  PendingRaster,
  Raster,
  Resources,
  RetainedPreview,
  StyleData,
  Tints
} from './types';
import { scaleGlyphEffectStyle } from './utils';

export class CompositeAtlasBuilder implements ICompositeAtlasBuilder {
  readonly #resources: Resources;
  readonly #textBuilder: TextGlyphBuilder;
  readonly #input: AtlasInput;
  readonly #images: Map<string, ImageSource>;

  constructor(resources: Resources, input: AtlasInput) {
    this.#resources = resources;
    this.#textBuilder = new TextGlyphBuilder(resources);
    this.#input = input;
    this.#images = new Map(input.images.map((image) => [image.letter, image]));
  }

  async build(inputs: ExportProjectData[], baseSize: number, baked = false, reuse?: AtlasReuse) {
    const levels = inputs.map((level) => ({ ...level, glyphList: [...level.glyphList] }));
    const previews = [];
    for (const level of levels) {
      previews.push(await this.#renderLevel(level, baseSize, baked));
    }

    const tints: Tints = new Map();
    const atlas = baked
      ? await this.#packBaked(levels, previews, reuse)
      : await this.#packComposite(levels, previews, tints, reuse);
    return {
      ...atlas,
      tints,
      imagePreviews: previews.map((level) => level.images),
      textPreviews: previews.map((level) => level.text)
    };
  }

  async #renderLevel(level: ExportProjectData, baseSize: number, baked: boolean): Promise<LevelPreviews> {
    const scale = (level.outputFont?.size ?? level.style.font.size) / baseSize;
    const style = await scaleGlyphEffectStyle(this.#input.style, scale, this.#resources.compose);
    const records = await this.#renderGroups(level.glyphList, scale, style);
    const images = new Map<string, Uint8Array>();
    const text = new Map<string, Uint8Array>();
    const pending: PendingRaster[] = [];

    for (const [index, glyph] of level.glyphList.entries()) {
      if (!glyph.width || !glyph.height) continue;
      const image = this.#images.get(glyph.letter);
      if (image) {
        const raster = await this.#renderImage(glyph, image, style, scale);
        images.set(glyph.letter, raster.binary);
        pending.push({ index, ...raster });
        continue;
      }
      const record = records.get(glyph.letter);
      if (!record) continue;
      const { binary, bounds, fillLeft, fillTop } = record;
      if (bounds) level.glyphList[index] = { ...glyph, ...bounds };
      const { trimOffsetLeft: trimLeft, trimOffsetTop: trimTop } = bounds ?? glyph;
      text.set(glyph.letter, binary);
      pending.push({ index, binary, origin: { kind: 'text', trimLeft, trimTop, fillLeft, fillTop } });
    }

    const origins = await calculateRasterOrigins(
      pending.map(({ origin }) => origin),
      baked,
      this.#resources.compose
    );
    const positioned = new Map<number, RetainedPreview>();
    pending.forEach(({ index, binary }, i) => positioned.set(index, { binary, ...origins[i] }));
    return { images, text, positioned };
  }

  async #renderGroups(glyphs: ExportGlyphData[], scale: number, style: StyleData) {
    const { groups } = this.#input;
    const byGroup = new Map<GlyphGroup | undefined, string[]>();
    for (const { letter } of glyphs) {
      if (this.#images.has(letter)) continue;
      const group = groups.find((item) => item.text.includes(letter));
      const letters = byGroup.get(group) ?? [];
      letters.push(letter);
      byGroup.set(group, letters);
    }
    const renders = await Promise.all(
      Array.from(byGroup, ([group, letters]) =>
        this.#textBuilder.build(letters, this.#input.renderConfig(group, scale, style))
      )
    );
    const records = new Map<string, JobResult<'text'>[number]>();
    for (const render of renders) {
      for (const [letter, record] of render) records.set(letter, record);
    }
    return records;
  }

  async #renderImage(glyph: ExportGlyphData, image: ImageSource, style: StyleData, scale: number): Promise<Raster> {
    if (!image.rawSource) throw new Error('Missing image glyph source');
    const { binary, canvas, padding } = await this.#resources.imagePreview(
      image.rawSource,
      image.effectFlags,
      style,
      image.scale * scale
    );
    if (!binary) throw new Error('Missing image glyph binary');
    return {
      binary,
      origin: {
        kind: 'image',
        width: glyph.width,
        height: glyph.height,
        displayWidth: canvas.width,
        displayHeight: canvas.height,
        padding
      }
    };
  }

  #packBaked(levels: ExportProjectData[], previews: LevelPreviews[], reuse?: AtlasReuse) {
    const builder = new MipAtlasBuilder(this.#resources.pages, this.#input.groups);
    return builder.build(
      levels,
      previews.map(({ positioned }) => positioned),
      reuse
    );
  }

  #groupPages(levels: ExportProjectData[], previews: LevelPreviews[], pageCount: number) {
    const pageByLetter = getAtlasPageByLetter(this.#input.groups);
    const pages: PageEntry[][] = Array.from({ length: pageCount }, () => []);
    for (const [levelIndex, level] of levels.entries()) {
      level.glyphList = level.glyphList.map((glyph, index) => {
        const page = pageByLetter.get(glyph.letter) ?? 0;
        const effects: Effects = new Map();
        const preview = previews[levelIndex].positioned.get(index);
        if (preview) pages[page].push({ preview, effects });
        return { ...glyph, page, effects };
      });
    }
    return pages;
  }

  async #packComposite(levels: ExportProjectData[], previews: LevelPreviews[], tints: Tints, reuse?: AtlasReuse) {
    const atlasNames = getAtlasNames(this.#input.groups);
    const pages = this.#groupPages(levels, previews, atlasNames.length);
    const packed = await Promise.all(
      pages.map((page, index) =>
        this.#resources.pages.compositePage(
          page.map(({ preview }) => preview),
          reuse?.pages.has(index) ? reuse.atlases[index] : undefined
        )
      )
    );
    this.#assignLayers(pages, packed, tints);
    const atlases = packed.map(({ canvas }) => canvas);
    const largest = Math.max(...atlases.map((canvas) => canvas.width));
    return {
      atlasPixels: packed.map(({ pixels }) => pixels),
      atlas: atlases[0],
      atlases,
      atlasNames,
      levels: levels.map((level) => ({
        ...level,
        layout: { ...level.layout, page: atlases.length, packWidth: largest, packHeight: largest },
        packCanvases: atlases
      }))
    };
  }

  // Cached sprites are page-local. Only published layers use global IDs.
  #assignLayers(pages: PageEntry[][], packed: Pick<JobResult<'composite'>, 'glyphs' | 'nextSprite'>[], tints: Tints) {
    let firstSprite = 0;
    for (const [pageIndex, { glyphs, nextSprite }] of packed.entries()) {
      if (firstSprite + nextSprite > 65536) throw new RangeError('Too many composite sprites');
      glyphs.forEach((quads, index) => {
        const { effects } = pages[pageIndex][index];
        for (const { layer, effect, tint } of quads) {
          const sprite = firstSprite + layer.sprite;
          const layers = effects.get(effect) ?? [];
          layers.push(new CompositeGlyphLayer({ ...layer, sprite }));
          effects.set(effect, layers);
          if (tint !== undefined) {
            const colors = tints.get(effect) ?? new Map<number, number>();
            colors.set(sprite, tint);
            tints.set(effect, colors);
          }
        }
      });
      firstSprite += nextSprite;
    }
  }
}
