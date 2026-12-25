import type { AtlasKeyInputs } from './types';

// FNV-1a over tagged values. Lengths, UTF-16 code units and doubles use little-endian bytes.
export class Hash32 {
  #hash = 0x811c9dc5;
  readonly #number = new DataView(new ArrayBuffer(8));

  static hashPlacement(input: AtlasKeyInputs): number {
    const hash = new Hash32();
    hash.beginArray(3);
    hash.add(input.layout);
    hash.add(input.font);
    hash.add(input.glyphs);
    return hash.digest();
  }

  static hashPackedAtlas(input: AtlasKeyInputs, placementKey: number): number {
    const hash = new Hash32();
    hash.beginArray(6);
    hash.add(placementKey);
    hash.add(input.baked);
    hash.add(input.groups);
    hash.add(input.outputFont);
    hash.add(input.globalAdjustMetric);
    hash.beginArray(input.glyphs.length);
    for (const { letter, type } of input.glyphs) {
      hash.beginArray(2);
      hash.add(letter);
      hash.add(type);
    }
    return hash.digest();
  }

  #byte(value: number) {
    this.#hash = Math.imul(this.#hash ^ value, 0x01000193);
  }

  #length(value: number) {
    for (let shift = 0; shift < 32; shift += 8) this.#byte((value >>> shift) & 255);
  }

  #text(value: string) {
    this.#length(value.length);
    for (let i = 0; i < value.length; i++) {
      const code = value.charCodeAt(i);
      this.#byte(code & 255);
      this.#byte(code >>> 8);
    }
  }

  // Stream an array using the same framing as add(array).
  beginArray(size: number): void {
    this.#byte(6);
    this.#length(size);
  }

  add(value: unknown): void {
    if (value === undefined) return this.#byte(0);
    if (value === null) return this.#byte(1);
    if (typeof value === 'boolean') return this.#byte(value ? 2 : 3);
    if (typeof value === 'number') {
      this.#byte(4);
      this.#number.setFloat64(0, value === 0 ? 0 : value, true);
      for (let i = 0; i < 8; i++) this.#byte(this.#number.getUint8(i));
      return;
    }
    if (typeof value === 'string') {
      this.#byte(5);
      return this.#text(value);
    }
    if (Array.isArray(value)) {
      this.beginArray(value.length);
      for (const item of value) this.add(item);
      return;
    }
    if (typeof value !== 'object') throw new TypeError('Invalid atlas key input');
    this.#byte(7);
    const fields = value as Record<string, unknown>;
    for (const key of Object.keys(fields).sort()) {
      if (fields[key] === undefined) continue;
      this.#byte(8);
      this.#text(key);
      this.add(fields[key]);
    }
    this.#byte(9);
  }

  digest(): number {
    return this.#hash >>> 0;
  }
}
