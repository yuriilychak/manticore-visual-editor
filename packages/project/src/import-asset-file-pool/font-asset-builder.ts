import type { Font } from 'fontkit/core';

import { AssetBuilder } from './asset-builder';
import { FONT_INFO_VERSION, FONT_UNICODE_BLOCKS } from './constants';
import { getFontCodePoints, parseFont, renderFontPreview, selectFontSample } from './font-preview';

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
    return parseFont(await this.readFile('source'), this.fileExtension);
  }

  #getCodePoints(font: Font): number[] {
    return getFontCodePoints(font);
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
    return selectFontSample(font, codePoints);
  }

  async #renderPreview(font: Font, sample: string): Promise<Buffer> {
    return renderFontPreview(font, sample);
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
