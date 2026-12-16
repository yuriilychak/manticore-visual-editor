import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { createCanvas } from '@napi-rs/canvas';
import type { Font } from 'fontkit/core';

import {
  EOT_FONT_DATA_SIZE_OFFSET,
  EOT_HEADER_BYTES,
  EOT_MIN_FONT_DATA_BYTES,
  FONT_FALLBACK_SAMPLE_LENGTH,
  FONT_PREVIEW_COLOR,
  FONT_PREVIEW_CONTENT_SIZE,
  FONT_PREVIEW_SAMPLES,
  FONT_PREVIEW_SIZE,
  FONT_SAMPLE_MIN_CODE_POINT
} from './constants';

export async function parseFont(fontData: Buffer, extension: string): Promise<Font> {
  const fontkit = await import('fontkit');
  if (extension === '.eot') {
    const fontDataSize = fontData.readUInt32LE(EOT_FONT_DATA_SIZE_OFFSET);
    if (fontDataSize < EOT_MIN_FONT_DATA_BYTES || fontDataSize > fontData.length - EOT_HEADER_BYTES)
      throw new Error('EOT font data is invalid.');
    fontData = fontData.subarray(fontData.length - fontDataSize);
  }
  const parsed = fontkit.create(fontData) as unknown as Font | { fonts: Font[] };
  const font = 'fonts' in parsed ? parsed.fonts[0] : parsed;
  if (!font) throw new Error('Font contains no faces.');
  return font;
}

export function getFontCodePoints(font: Font): number[] {
  return [...new Set(font.characterSet)].sort((a, b) => a - b);
}

export function selectFontSample(font: Font, codePoints: readonly number[]): string {
  const sample = FONT_PREVIEW_SAMPLES.find((text) =>
    [...text].every((character) => font.hasGlyphForCodePoint(character.codePointAt(0)!))
  );
  if (sample) return sample;

  const fallback = codePoints
    .filter((codePoint) => codePoint >= FONT_SAMPLE_MIN_CODE_POINT && font.glyphForCodePoint(codePoint).bbox.width > 0)
    .slice(0, FONT_FALLBACK_SAMPLE_LENGTH)
    .map((codePoint) => String.fromCodePoint(codePoint))
    .join('');
  if (!fallback) throw new Error('Font has no drawable glyphs.');
  return fallback;
}

export async function renderFontPreview(font: Font, sample: string): Promise<Buffer> {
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

export async function createFontPreview(filePath: string): Promise<Buffer> {
  const font = await parseFont(await readFile(filePath), path.extname(filePath).toLowerCase());
  const codePoints = getFontCodePoints(font);
  return renderFontPreview(font, selectFontSample(font, codePoints));
}
