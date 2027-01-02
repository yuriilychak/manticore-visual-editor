import { MAX_U32 } from '../constants';
import type { ProjectImageSlice9 } from '../image-polygon-settings';
import { type AtlasCharacter, readAnimations, writeAnimations } from './animations';
import { check, integer, Reader, Writer } from './binary';

type Placement = { x: number; y: number; rotation: number };
export type AtlasPiece = Placement & {
  mesh: boolean;
  offsetX: number;
  offsetY: number;
  points: number[];
  indices: number[];
};
export type RuntimeSprite = { id: number; name?: string; width: number; height: number } & (
  | ({ kind: 'quad'; border: boolean; slice9?: ProjectImageSlice9 } & Placement)
  | { kind: 'pieces'; boxX: number; boxY: number; pieces: AtlasPiece[] }
);
export type AtlasMetadata = { size: number; sprites: RuntimeSprite[]; characters: AtlasCharacter[] };

function validatePlacement(side: number, p: Placement, width: number, height: number) {
  const turns = integer(p.rotation / 90, 3);
  check(
    width > 0 && height > 0 && p.x + (turns % 2 ? height : width) <= side && p.y + (turns % 2 ? width : height) <= side,
    'Sprite outside atlas'
  );
}
function validate(side: number, s: RuntimeSprite) {
  integer(s.width, 4096, 1);
  integer(s.height, 4096, 1);
  if (s.kind === 'quad') {
    const pad = s.border ? 2 : 0;
    validatePlacement(side, s, s.width + pad, s.height + pad);
    if (s.slice9)
      check(s.slice9.left + s.slice9.right <= s.width && s.slice9.top + s.slice9.bottom <= s.height, 'Invalid Slice9');
    return;
  }
  integer(s.boxX, 127, -128);
  integer(s.boxY, 127, -128);
  check(s.pieces.some((p) => p.offsetX === 0) && s.pieces.some((p) => p.offsetY === 0), 'Invalid piece origins');
  for (const p of s.pieces) {
    const n = integer(p.points.length / 2, 256, 3);
    const xs = p.points.filter((_, i) => !(i % 2)),
      ys = p.points.filter((_, i) => i % 2);
    check(!Math.min(...xs) && !Math.min(...ys), 'Invalid piece coordinates');
    validatePlacement(side, p, Math.max(...xs), Math.max(...ys));
    check(
      p.indices.length > 0 &&
        p.indices.length % 3 === 0 &&
        p.indices.every((i) => Number.isInteger(i) && i >= 0 && i < n),
      'Invalid triangle indices'
    );
  }
}

function writePiece(w: Writer, p: AtlasPiece) {
  const offset = p.offsetX || p.offsetY;
  const n = p.points.length / 2;
  w.xy(p.x, p.y);
  w.byte((p.rotation / 90) | (p.mesh ? 8 : 0) | (offset ? 16 : 0));
  w.byte(n - 3);
  if (offset) {
    w.u(p.offsetX);
    w.u(p.offsetY);
  }
  for (let i = 0; i < p.points.length; i += 2) w.xy(p.points[i], p.points[i + 1]);
  w.u(p.indices.length / 3);
  if (n > 32) {
    for (const v of p.indices) w.byte(v);
  } else
    for (let i = 0; i < p.indices.length; i += 3)
      w.word((p.indices[i] << 10) | (p.indices[i + 1] << 5) | p.indices[i + 2]);
}

function readPiece(r: Reader): AtlasPiece {
  const [x, y] = r.xy(),
    flags = r.byte(),
    n = integer(r.byte() + 3, 256);
  check(!(flags & 0xe4));
  const offsetX = flags & 16 ? r.u() : 0,
    offsetY = flags & 16 ? r.u() : 0;
  const points: number[] = [],
    indices: number[] = [];
  for (let i = 0; i < n; i++) points.push(...r.xy());
  const count = integer(r.u(), Math.floor(r.remaining / (n > 32 ? 3 : 2)), 1);
  for (let i = 0; i < count; i++) {
    if (n > 32) indices.push(r.byte(), r.byte(), r.byte());
    else {
      const t = integer(r.word(), 32767);
      indices.push(t >> 10, (t >> 5) & 31, t & 31);
    }
  }
  return { x, y, rotation: (flags & 3) * 90, mesh: !!(flags & 8), offsetX, offsetY, points, indices };
}

function writeSprite(w: Writer, s: RuntimeSprite) {
  const flags = s.name === undefined ? 0 : 32;
  if (s.kind === 'quad') {
    const pad = s.border ? 2 : 0;
    w.byte(flags | (s.rotation / 90) | (s.slice9 ? 8 : 0) | (s.border ? 128 : 0));
    w.u(s.width + pad);
    w.u(s.height + pad);
    if (s.name !== undefined) w.name(s.name);
    if (s.slice9) {
      const { left, top, right, bottom } = s.slice9;
      w.xy(left, top);
      w.xy(right, bottom);
    }
    w.xy(s.x, s.y);
  } else {
    w.byte(flags | 16);
    if (s.name !== undefined) w.name(s.name);
    w.byte(s.boxX + 128);
    w.byte(s.boxY + 128);
    w.xy(s.width - 1, s.height - 1);
    w.u(s.pieces.length);
    for (const piece of s.pieces) writePiece(w, piece);
  }
}

function readSprite(r: Reader, id: number): RuntimeSprite {
  const flags = r.byte();
  check(!(flags & 0x44));
  if (flags & 16) {
    check(!(flags & 0x8b));
    const name = flags & 32 ? r.name() : undefined;
    const boxX = r.byte() - 128,
      boxY = r.byte() - 128,
      [w, h] = r.xy();
    const count = integer(r.u(), Math.floor(r.remaining / 17), 1);
    return {
      id,
      name,
      kind: 'pieces',
      boxX,
      boxY,
      width: w + 1,
      height: h + 1,
      pieces: Array.from({ length: count }, () => readPiece(r))
    };
  }
  const border = !!(flags & 128),
    pad = border ? 2 : 0;
  const width = r.u() - pad,
    height = r.u() - pad,
    name = flags & 32 ? r.name() : undefined;
  let slice9;
  if (flags & 8) {
    const [left, top] = r.xy(),
      [right, bottom] = r.xy();
    slice9 = { left, top, right, bottom };
  }
  const [x, y] = r.xy();
  return { id, name, kind: 'quad', x, y, width, height, border, slice9, rotation: (flags & 3) * 90 };
}

function checkSprite(s: RuntimeSprite, size: number, names: Set<string>) {
  if (s.name !== undefined) {
    check(!names.has(s.name), `Duplicate public sprite name: ${s.name}`);
    names.add(s.name);
  }
  validate(size, s);
}

export function encodeAtlasMetadata(metadata: AtlasMetadata): Uint8Array {
  const { characters, size } = metadata;
  const level = integer(Math.log2(size) - 5, 7);
  const w = new Writer();
  w.byte(77);
  w.byte(84);
  w.byte(65);
  w.byte(1);
  w.byte((level << 2) | (characters.length ? 2 : 0));
  const sprites = [...metadata.sprites].sort((a, b) => a.id - b.id);
  w.u(sprites.length);
  const names = new Set<string>();
  let previous = -1;
  for (const s of sprites) {
    checkSprite(s, size, names);
    integer(s.id, MAX_U32, previous + 1);
    w.u(s.id - Math.max(previous, 0));
    previous = s.id;
    writeSprite(w, s);
  }
  if (characters.length)
    writeAnimations(
      w,
      characters,
      sprites.map((s) => s.id)
    );
  return w.finish();
}

export function decodeAtlasMetadata(bytes: Uint8Array): AtlasMetadata {
  const r = new Reader(bytes);
  check(r.byte() === 77 && r.byte() === 84 && r.byte() === 65 && r.byte() === 1, 'Unknown atlas format');
  const flags = r.byte();
  check(!(flags & 0xe1));
  const size = 1 << ((flags >> 2) + 5);
  const n = integer(r.u(), Math.min(65536, Math.floor(r.remaining / 7)));
  const sprites: RuntimeSprite[] = [],
    names = new Set<string>();
  let id = 0;
  for (let i = 0; i < n; i++) {
    id = integer(id + r.u(), MAX_U32, i ? id + 1 : 0);
    const s = readSprite(r, id);
    checkSprite(s, size, names);
    sprites.push(s);
  }
  const characters =
    flags & 2
      ? readAnimations(
          r,
          sprites.map((s) => s.id)
        )
      : [];
  check(!r.remaining, 'Trailing atlas metadata');
  return { size, sprites, characters };
}
