import { MAX_U16, MAX_U32 } from '../constants';
import { isAssetName } from '../validation';

export function check(valid: unknown, message = 'Invalid atlas metadata'): asserts valid {
  if (!valid) throw new Error(message);
}

export function integer(n: number, max: number, min = 0) {
  check(Number.isInteger(n) && n >= min && n <= max, `Atlas value ${n} outside ${min}..${max}`);
  return n;
}

export class Writer {
  #bytes: number[] = [];
  byte(n: number) {
    this.#bytes.push(integer(n, 255));
  }
  word(n: number) {
    integer(n, MAX_U16);
    this.byte(n & 255);
    this.byte(n >>> 8);
  }
  xy(x: number, y: number) {
    integer(x, 4095);
    integer(y, 4095);
    this.byte(x & 255);
    this.byte((x >>> 8) | ((y & 15) << 4));
    this.byte(y >>> 4);
  }
  u(n: number) {
    integer(n, MAX_U32);
    while (n >= 128) {
      this.byte((n & 127) | 128);
      n >>>= 7;
    }
    this.byte(n);
  }
  s(n: number) {
    integer(n, 0x7fffffff, -0x80000000);
    this.u(((n << 1) ^ (n >> 31)) >>> 0);
  }
  name(value: string) {
    check(isAssetName(value), `Expected 1–32 printable ASCII characters in atlas name "${value}"`);
    for (let i = 0; i < value.length; i++) this.byte(value.charCodeAt(i) | (i === value.length - 1 ? 128 : 0));
  }
  append(data: Uint8Array) {
    for (const b of data) this.#bytes.push(b);
  }
  finish() {
    return Uint8Array.from(this.#bytes);
  }
}

export class Reader {
  #position = 0;
  readonly #data: Uint8Array;
  constructor(data: Uint8Array) {
    this.#data = data;
  }
  get remaining() {
    return this.#data.length - this.#position;
  }
  byte() {
    check(this.remaining > 0, 'Truncated atlas metadata');
    return this.#data[this.#position++];
  }
  word() {
    return this.byte() | (this.byte() << 8);
  }
  xy(): [number, number] {
    const lo = this.byte(),
      mid = this.byte(),
      hi = this.byte();
    return [lo | ((mid & 15) << 8), (mid >> 4) | (hi << 4)];
  }
  u() {
    let n = 0;
    for (let shift = 0; shift <= 28; shift += 7) {
      const b = this.byte();
      n += (b & 127) * 2 ** shift;
      if (b < 128) {
        check(!shift || b);
        return integer(n, MAX_U32);
      }
    }
    throw new Error('Invalid atlas varint');
  }
  s() {
    const n = this.u();
    return (n >>> 1) ^ -(n & 1);
  }
  name() {
    let value = '';
    for (let i = 0; i < 32; i++) {
      const b = this.byte();
      value += String.fromCharCode(integer(b & 127, 126, 32));
      if (b & 128) return value;
    }
    throw new Error('Unterminated atlas name');
  }
}

export type Stream = { mode: number; data: Uint8Array };
export function shortest(modes: ((w: Writer) => void)[], start = 0): Stream {
  return modes
    .map((write, i) => {
      const w = new Writer();
      write(w);
      return { mode: start + i, data: w.finish() };
    })
    .reduce((a, b) => (a.data.length <= b.data.length ? a : b));
}
