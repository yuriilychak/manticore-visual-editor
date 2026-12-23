import type { PackableRectangle } from 'maxrects-packer/rectangles';

export interface GlyphDraw {
  source: number;
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  dw: number;
  dh: number;
}

/** Transfer Rust placement triples without cloning per-glyph objects across workers. */
export function encodePreviewPlacements(placements: readonly { index: number; x: number; y: number }[]): ArrayBuffer {
  const bytes = new ArrayBuffer(4 + placements.length * 6);
  const view = new DataView(bytes);
  view.setUint32(0, placements.length, true);
  placements.forEach(({ index, x, y }, item) => {
    if (![index, x, y].every((value) => Number.isInteger(value) && value >= 0 && value <= 0xffff))
      throw new RangeError('Invalid preview placement.');
    const offset = 4 + item * 6;
    view.setUint16(offset, index, true);
    view.setUint16(offset + 2, x, true);
    view.setUint16(offset + 4, y, true);
  });
  return bytes;
}

export function decodePreviewPlacements(bytes: ArrayBuffer, rectangles: readonly PackableRectangle[]):
  Array<{ index: number; x: number; y: number }> {
  if (bytes.byteLength < 4) throw new Error('Invalid preview placements.');
  const view = new DataView(bytes);
  const count = view.getUint32(0, true);
  if (count !== rectangles.length || bytes.byteLength !== 4 + count * 6)
    throw new Error('Invalid preview placements.');
  const seen = new Set<number>();
  return Array.from({ length: count }, (_, item) => {
    const offset = 4 + item * 6;
    const index = view.getUint16(offset, true);
    if (index >= rectangles.length || seen.has(index)) throw new Error('Invalid preview placement index.');
    seen.add(index);
    return { index, x: view.getUint16(offset + 2, true), y: view.getUint16(offset + 4, true) };
  });
}
