import { encodeCompositeGlyphBuildRequest } from '@snowb/export-core/glyph-build-request';

import type { NativeFonts, RecordData, TextChunk } from './types';

// A valid one-pixel BASIC record marks where Rust substitutes each native mask.
const PLACEHOLDER = new Uint8Array([1, 0, 1, 0, 255, 255, 255, 255]);

export async function nativeText(native: NativeFonts, chunk: TextChunk) {
  const { font, stroke, settings } = chunk;
  const letters = chunk.letters.slice(chunk.start, chunk.end);
  const bounds = Boolean(stroke || settings.shadow);
  const header = {
    fonts: font.fonts.map(({ id }) => id),
    letters,
    size: font.size,
    sharp: font.sharp,
    axes: font.variationSettings,
    bounds,
    stroke:
      stroke?.strokeType === 0 && stroke.width > 0
        ? [
            stroke.width,
            { butt: 0, round: 1, square: 2 }[stroke.lineCap] | ({ miter: 0, round: 1, bevel: 2 }[stroke.lineJoin] << 2)
          ]
        : undefined
  };
  const style = encodeCompositeGlyphBuildRequest(0, [{ ...settings, basic: PLACEHOLDER }], 'textMask');
  const output = await native.compose('textBatch', [new TextEncoder().encode(JSON.stringify(header)), style]);
  if (output.length !== letters.length) throw new Error('Incomplete native text batch');
  const missing: string[] = [];
  const records: (RecordData | undefined)[] = [];
  for (const [index, bytes] of output.entries()) {
    const letter = letters[index];
    if (!bytes.length) {
      missing.push(letter);
      records.push(undefined);
      continue;
    }
    if (bytes.length === 1 && bytes[0] === 0) continue;
    const end = bytes.length - (bounds ? 16 : 0);
    if (end <= 8) throw new Error('Invalid native text result');
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    records.push({
      letter,
      fillLeft: view.getInt32(0, true),
      fillTop: view.getInt32(4, true),
      binary: bytes.subarray(8, end),
      bounds: bounds
        ? {
            trimOffsetLeft: view.getInt32(end, true),
            trimOffsetTop: view.getInt32(end + 4, true),
            width: view.getUint32(end + 8, true),
            height: view.getUint32(end + 12, true)
          }
        : undefined
    });
  }
  return {
    missing,
    merge(fallback: RecordData[] = []) {
      const byLetter = new Map(fallback.map((record) => [record.letter, record]));
      let index = 0;
      return records.flatMap((record) => record ?? byLetter.get(missing[index++]) ?? []);
    }
  };
}
