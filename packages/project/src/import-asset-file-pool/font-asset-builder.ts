import { createCanvas } from '@napi-rs/canvas';
import type { Font } from 'fontkit/core';

import { AssetBuilder } from './asset-builder';
import {
  EOT_FONT_DATA_SIZE_OFFSET,
  EOT_HEADER_BYTES,
  EOT_MIN_FONT_DATA_BYTES,
  FONT_FALLBACK_SAMPLE_LENGTH,
  FONT_INFO_VERSION,
  FONT_PREVIEW_COLOR,
  FONT_PREVIEW_CONTENT_SIZE,
  FONT_PREVIEW_SAMPLES,
  FONT_PREVIEW_SIZE,
  FONT_SAMPLE_MIN_CODE_POINT,
  FONT_UNICODE_BLOCKS
} from './constants';

export class FontAssetBuilder extends AssetBuilder {
  protected async buildAsset(): Promise<void> {
    const font = await this.#readFont();
    const codePoints = this.#getCodePoints(font);
    const codePointRanges = this.#getCodePointRanges(codePoints);
    const unicodeBlocks = this.#getUnicodeBlocks(codePoints);
    const sample = this.#selectSample(font, codePoints);
    const preview = await this.#renderPreview(font, sample);
    await this.#writeGeneratedFiles(font, codePointRanges, unicodeBlocks, preview);
  }

  async #readFont(): Promise<Font> {
    const fontkit = await import('fontkit');
    let fontData = await this.readFile('source');
    if (this.fileExtension === '.eot') {
      const fontDataSize = fontData.readUInt32LE(EOT_FONT_DATA_SIZE_OFFSET);
      if (fontDataSize < EOT_MIN_FONT_DATA_BYTES || fontDataSize > fontData.length - EOT_HEADER_BYTES)
        throw new Error('EOT font data is invalid.');
      fontData = fontData.subarray(fontData.length - fontDataSize);
    }
    const parsed = fontkit.create(fontData);
    const font = 'fonts' in parsed ? parsed.fonts[0] : parsed;
    if (!font) throw new Error('Font contains no faces.');
    return font;
  }

  #getCodePoints(font: Font): number[] {
    return [...new Set(font.characterSet)].sort((a, b) => a - b);
  }

  #getCodePointRanges(codePoints: readonly number[]): [number, number][] {
    const ranges: [number, number][] = [];
    for (const codePoint of codePoints) {
      const previous = ranges.at(-1);
      if (previous && previous[1] + 1 === codePoint) previous[1] = codePoint;
      else ranges.push([codePoint, codePoint]);
    }
    return ranges;
  }

  #getUnicodeBlocks(codePoints: readonly number[]): { name: string; glyphCount: number }[] {
    return FONT_UNICODE_BLOCKS.map(([name, start, end]) => ({
      name,
      glyphCount: codePoints.filter((codePoint) => codePoint >= start && codePoint <= end).length
    }));
  }

  #selectSample(font: Font, codePoints: readonly number[]): string {
    const sample = FONT_PREVIEW_SAMPLES.find((text) =>
      [...text].every((character) => font.hasGlyphForCodePoint(character.codePointAt(0)!))
    );
    if (sample) return sample;

    const fallback = codePoints
      .filter(
        (codePoint) => codePoint >= FONT_SAMPLE_MIN_CODE_POINT && font.glyphForCodePoint(codePoint).bbox.width > 0
      )
      .slice(0, FONT_FALLBACK_SAMPLE_LENGTH)
      .map((codePoint) => String.fromCodePoint(codePoint))
      .join('');
    if (!fallback) throw new Error('Font has no drawable glyphs.');
    return fallback;
  }

  async #renderPreview(font: Font, sample: string): Promise<Buffer> {
    const run = font.layout(sample);
    const { bbox } = run;
    if (bbox.width <= 0 || bbox.height <= 0) throw new Error('Font has no drawable glyphs.');

    const scale = Math.min(FONT_PREVIEW_CONTENT_SIZE / bbox.width, FONT_PREVIEW_CONTENT_SIZE / bbox.height);
    const canvas = createCanvas(FONT_PREVIEW_SIZE, FONT_PREVIEW_SIZE);
    const context = canvas.getContext('2d');
    context.fillStyle = FONT_PREVIEW_COLOR;
    const originX = (FONT_PREVIEW_SIZE - bbox.width * scale) / 2 - bbox.minX * scale;
    const baselineY = (FONT_PREVIEW_SIZE - bbox.height * scale) / 2 + bbox.maxY * scale;
    let advanceX = 0;
    for (let index = 0; index < run.glyphs.length; index++) {
      const position = run.positions[index];
      context.save();
      context.translate(originX + (advanceX + position.xOffset) * scale, baselineY - position.yOffset * scale);
      context.scale(1, -1);
      context.beginPath();
      run.glyphs[index].render(context, font.unitsPerEm * scale);
      context.restore();
      advanceX += position.xAdvance;
    }
    return canvas.encode('png');
  }

  async #writeGeneratedFiles(
    font: Font,
    codePointRanges: readonly [number, number][],
    unicodeBlocks: readonly { name: string; glyphCount: number }[],
    preview: Buffer
  ): Promise<void> {
    await Promise.all([
      this.writeFile('preview.png', preview),
      this.writeFile(
        'font-info.json',
        `${JSON.stringify(
          {
            version: FONT_INFO_VERSION,
            familyName: font.familyName,
            subfamilyName: font.subfamilyName,
            postscriptName: font.postscriptName,
            glyphCount: font.numGlyphs,
            codePointRanges,
            unicodeBlocks
          },
          null,
          2
        )}\n`
      )
    ]);
  }
}
