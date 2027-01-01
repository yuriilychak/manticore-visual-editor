import { CompositeGlyphEffect, type ExportProjectData } from '@snowb/export-core';
import { createBasicGlyphBinary, encodePreviewLevels, joinPreviewLevels } from '@snowb/export-core/compositor';
import {
  createCompositeGlyphFromSettings,
  encodeGlyphBuildRequest,
  encodeCompositeGlyphBuildRequest
} from '@snowb/export-core/glyph-build-request';
import type { GlyphLayerCache } from '@snowb/project-core';

import { CompositeAtlasBuilder } from './CompositeAtlasBuilder';
import { FillType, ImageEffectFlag } from './enums';
import type {
  AtlasBuild,
  AtlasReuse,
  GenerationInput,
  IFontFamilyBuilder,
  ImageMipSource,
  Operation,
  Resources
} from './types';
import { renderMipLevel, scaleGlyphEffectStyle } from './utils';

export class FontFamilyBuilder implements IFontFamilyBuilder {
  readonly #resources: Resources;
  readonly #input: GenerationInput;
  readonly #onProgress: Operation['onProgress'];
  readonly #baseSize: number;
  #emptyImage?: Uint8Array;
  #emptyText?: Uint8Array;

  constructor(resources: Resources, input: GenerationInput, onProgress?: Operation['onProgress']) {
    this.#resources = resources;
    this.#input = input;
    this.#onProgress = onProgress;
    this.#baseSize = input.project.outputFont?.size ?? input.project.style.font.size;
  }

  async build(restored: GlyphLayerCache | null, reuse?: AtlasReuse) {
    const { project, sizes, groups, output } = this.#input;
    const baked = !output.composit;
    // Pre-existing image sprites have a hollow stroke even when their tints are current.
    const needsImageStrokes =
      restored &&
      !baked &&
      !restored.data.packed?.filledImageStrokes &&
      this.#input.images.some((image) => image.effectFlags & ImageEffectFlag.STROKE);
    if (!needsImageStrokes && restored?.canReuse(sizes, project, groups, baked)) {
      this.#onProgress?.('Restoring saved font atlas', 0, 1);
      const family = await restored.restore(project, groups, baked);
      // Older composite atlases stored gradient strokes as untinted color sprites.
      // Rebuild them once so the next save captures the individual stop masks.
      if (baked || this.#input.style.stroke.type !== FillType.GRADIENT) return family;
      const tints = family.tints.get(CompositeGlyphEffect.Stroke);
      const hasBakedStroke = family.levels.some((level) =>
        level.glyphList.some((glyph) =>
          glyph.effects?.get(CompositeGlyphEffect.Stroke)?.some((layer) => !tints?.has(layer.sprite))
        )
      );
      if (!hasBakedStroke) return family;
    }

    const levels = await this.#prepareLevels();
    this.#onProgress?.(`Combining ${sizes.length} font sizes into atlas pages`, sizes.length, sizes.length + 1);
    const builder = new CompositeAtlasBuilder(this.#resources, this.#input);
    const atlas = await builder.build(levels, this.#baseSize, baked, reuse);
    return this.#assembleGlyphBinaries(atlas);
  }

  async #prepareLevels() {
    const { project, sizes } = this.#input;
    const levels: ExportProjectData[] = [];
    for (const [index, size] of sizes.entries()) {
      const label = `${size} px (${index + 1}/${sizes.length})`;
      this.#onProgress?.(`Preparing font size ${label}`, index, sizes.length + 1);
      if (size === this.#baseSize) {
        levels.push(project);
        continue;
      }
      const images = await this.#renderMipImages(size, index);
      this.#onProgress?.(`Rendering and packing glyphs at ${label}`, index, sizes.length + 1);
      levels.push(await renderMipLevel(project, size, this.#input, images, this.#resources.compose));
    }
    return levels;
  }

  async #renderMipImages(size: number, index: number) {
    const { style, images, sizes } = this.#input;
    const ratio = size / this.#baseSize;
    const levelStyle = await scaleGlyphEffectStyle(style, ratio, this.#resources.compose);
    const levelImages = new Map<string, ImageMipSource>();
    await Promise.all(
      images.map(async ({ rawSource, letter, effectFlags, scale }) => {
        if (!rawSource) return;
        this.#onProgress?.(`Rendering image effects for ${size} px: ${letter}`, index, sizes.length + 1);
        const preview = await this.#resources.imagePreview(rawSource, effectFlags, levelStyle, scale * ratio);
        levelImages.set(letter, preview);
      })
    );
    return levelImages;
  }

  async #assembleGlyphBinaries({ imagePreviews, textPreviews, ...family }: AtlasBuild) {
    const imageBinaries: Array<[string, Uint8Array]> = [];
    const textBinaries: Array<[string, Uint8Array]> = [];
    const compose = this.#resources.compose;
    const pending: { letter: string; records: Uint8Array[]; target: [string, Uint8Array] }[] = [];
    const flush = async () => {
      if (!compose || !pending.length) return;
      const binaries = await compose(
        'join',
        pending.map(({ letter, records }) => encodePreviewLevels(letter, records))
      );
      for (const [index, { letter, records, target }] of pending.entries()) {
        const binary = binaries[index];
        target[1] = binary;
        this.#resources.joined.set(records[0], { letter, records, binary });
      }
      pending.length = 0;
    };
    for (const [index, glyph] of family.levels[0].glyphList.entries()) {
      const image = glyph.type === 'image';
      const previews = image ? imagePreviews : textPreviews;
      const records: Uint8Array[] = [];
      for (const [level, data] of family.levels.entries()) {
        const current = data.glyphList[index];
        if (current?.letter !== glyph.letter || current.type !== glyph.type)
          throw new Error('Glyph identity changed between sizes');
        const record = previews[level].get(glyph.letter);
        if (!record && current.width && current.height)
          throw new Error(`Missing retained glyph for ${glyph.letter} at level ${level}`);
        records.push(record ?? (await this.#emptyRecord(image)));
      }

      const cached = this.#cachedBinary(glyph.letter, records);
      const target: [string, Uint8Array] = [glyph.letter, cached ?? new Uint8Array()];
      (image ? imageBinaries : textBinaries).push(target);
      if (cached) continue;
      if (compose) {
        pending.push({ letter: glyph.letter, records, target });
        if (pending.length === 64) await flush();
      } else {
        const binary = await joinPreviewLevels(glyph.letter, records);
        target[1] = binary;
        this.#resources.joined.set(records[0], { letter: glyph.letter, records, binary });
      }
    }
    await flush();
    return { ...family, imageBinaries, textBinaries };
  }

  // Level records are immutable. Rejoin only when a contributing mip changed.
  #cachedBinary(letter: string, records: Uint8Array[]) {
    const previous = this.#resources.joined.get(records[0]);
    if (previous?.letter !== letter || previous.records.length !== records.length) return;
    if (records.every((record, i) => record === previous.records[i])) return previous.binary;
  }

  // The joiner assigns the character's scalar ID to the shared empty record.
  async #emptyRecord(image: boolean) {
    const cached = image ? this.#emptyImage : this.#emptyText;
    if (cached) return cached;
    const compose = this.#resources.compose;
    const basic = new Uint8Array(4);
    if (image) {
      this.#emptyImage = compose
        ? (await compose('glyph', [encodeGlyphBuildRequest({ glyphId: 0, basic })]))[0]
        : await createBasicGlyphBinary(0, basic);
      return this.#emptyImage;
    }
    const levels = [
      { basic, gradient: { kind: 0 as const, angle: 0, stops: [{ offset: 0, color: new Uint8Array(4) }] } }
    ];
    this.#emptyText = compose
      ? (await compose('glyph', [encodeCompositeGlyphBuildRequest(0, levels, 'textMask')]))[0]
      : await createCompositeGlyphFromSettings(0, levels, 'textMask');
    return this.#emptyText;
  }
}
