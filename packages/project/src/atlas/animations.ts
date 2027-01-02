import { MAX_U16 } from '../constants';
import { check, integer, Reader, shortest, type Stream, Writer } from './binary';

type Named = { key: number; name: string };
export type AtlasFrame = { spriteId: number; x: number; y: number };
export type AtlasClip = Named & { fps: number; frames: AtlasFrame[] };
export type AtlasSkin = Named & { clips: AtlasClip[] };
export type AtlasCharacter = Named & { width: number; height: number; skins: AtlasSkin[] };

function references(ids: number[], count: number): Stream {
  const bits = Math.ceil(Math.log2(count));
  const consecutive = ids.every((v, i) => v === ids[0] + i);
  return shortest(
    [
      ...(consecutive ? [(w: Writer) => w.u(ids[0])] : []),
      (w) => {
        w.u(ids[0]);
        for (let i = 1; i < ids.length; i++) w.s(ids[i] - ids[i - 1]);
      },
      (w) => {
        let pending = 0,
          used = 0;
        for (const id of ids) {
          pending |= id << used;
          used += bits;
          while (used >= 8) {
            w.byte(pending & 255);
            pending >>>= 8;
            used -= 8;
          }
        }
        if (used) w.byte(pending);
      }
    ],
    consecutive ? 0 : 1
  );
}

function readReferences(r: Reader, mode: number, n: number, sprites: number[]) {
  check(mode !== 3);
  const bits = Math.ceil(Math.log2(sprites.length));
  let pending = 0,
    used = 0,
    index = 0;
  const frames: AtlasFrame[] = [];
  for (let i = 0; i < n; i++) {
    if (mode === 2) {
      while (used < bits) {
        pending |= r.byte() << used;
        used += 8;
      }
      index = pending & ((1 << bits) - 1);
      pending >>>= bits;
      used -= bits;
    } else index = i ? index + (mode === 0 ? 1 : r.s()) : r.u();
    const spriteId = sprites[index];
    check(spriteId !== undefined, 'Invalid atlas frame reference');
    frames.push({ spriteId, x: 0, y: 0 });
  }
  check(!pending);
  return frames;
}

function axis(values: number[]): Stream {
  const counts = new Map<number, number>();
  let common = values[0],
    max = 0;
  for (const value of values) {
    integer(value, 0x7fffffff, -0x80000000);
    const n = (counts.get(value) ?? 0) + 1;
    counts.set(value, n);
    if (n > max || (n === max && value < common)) {
      common = value;
      max = n;
    }
  }
  if (counts.size === 1) {
    const w = new Writer();
    if (common) w.s(common);
    return { mode: common ? 1 : 0, data: w.finish() };
  }
  const sparse = (w: Writer) => {
    w.s(common);
    w.u(values.length - max);
    let from = 0;
    values.forEach((v, i) => {
      if (v !== common) {
        w.u(i - from);
        w.s(v);
        from = i + 1;
      }
    });
  };
  if (values.some((v, i) => i && Math.abs(v - values[i - 1]) > 0x7fffffff)) return shortest([sparse], 3);
  return shortest([(w) => values.forEach((v, i) => w.s(i ? v - values[i - 1] : v)), sparse], 2);
}

function readAxis(r: Reader, mode: number, frames: AtlasFrame[], key: 'x' | 'y') {
  if (!mode) return;
  let value = r.s();
  for (let i = 0; i < frames.length; i++) {
    if (i && mode === 2) value = integer(value + r.s(), 0x7fffffff, -0x80000000);
    frames[i][key] = value;
  }
  if (mode === 3) {
    const n = integer(r.u(), frames.length);
    let i = 0;
    for (let k = 0; k < n; k++) {
      i += r.u();
      check(i < frames.length);
      frames[i++][key] = r.s();
    }
  }
}

export function writeAnimations(w: Writer, characters: AtlasCharacter[], sprites: number[]) {
  const indices = new Map(sprites.map((id, i) => [id, i]));
  const keys = new Set<number>();
  function group<T extends Named>(records: T[], write: (item: T) => void) {
    w.byte(integer(records.length, 255, 1));
    const names = new Set<string>();
    for (const record of [...records].sort((a, b) => a.key - b.key)) {
      check(!keys.has(record.key) && !names.has(record.name), 'Duplicate spritesheet key or name');
      keys.add(record.key);
      names.add(record.name);
      w.byte(integer(record.key, 255, 1));
      w.name(record.name);
      write(record);
    }
  }
  group(characters, (c) => {
    w.u(integer(c.width, MAX_U16, 1));
    w.u(integer(c.height, MAX_U16, 1));
    group(c.skins, (skin) =>
      group(skin.clips, (clip) => {
        w.byte(integer(clip.fps, 256, 1) - 1);
        w.word(integer(clip.frames.length, MAX_U16, 1));
        const refs = references(
          clip.frames.map((f) => {
            const i = indices.get(f.spriteId);
            check(i !== undefined, 'Missing sprite');
            return i;
          }),
          sprites.length
        );
        const x = axis(clip.frames.map((f) => f.x)),
          y = axis(clip.frames.map((f) => f.y));
        w.byte(refs.mode | (x.mode << 2) | (y.mode << 4));
        w.append(refs.data);
        w.append(x.data);
        w.append(y.data);
      })
    );
  });
}

export function readAnimations(r: Reader, sprites: number[]): AtlasCharacter[] {
  check(sprites.length);
  const keys = new Set<number>();
  function group<T>(read: () => T) {
    const names = new Set<string>();
    let previous = 0;
    return Array.from({ length: integer(r.byte(), 255, 1) }, () => {
      const key = r.byte(),
        name = r.name();
      check(key > previous && !keys.has(key) && !names.has(name));
      previous = key;
      keys.add(key);
      names.add(name);
      return { key, name, ...read() };
    });
  }
  return group(() => ({
    width: integer(r.u(), MAX_U16, 1),
    height: integer(r.u(), MAX_U16, 1),
    skins: group(() => ({
      clips: group(() => {
        const fps = r.byte() + 1,
          n = integer(r.word(), MAX_U16, 1),
          flags = r.byte();
        check(flags < 64);
        const frames = readReferences(r, flags & 3, n, sprites);
        readAxis(r, (flags >> 2) & 3, frames, 'x');
        readAxis(r, flags >> 4, frames, 'y');
        return { fps, frames };
      })
    }))
  }));
}
