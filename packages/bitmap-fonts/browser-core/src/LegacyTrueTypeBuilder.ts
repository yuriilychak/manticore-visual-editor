const SFNT_VERSION = 0x00010000;
const TRUE_VERSION = 0x74727565;
const CHECKSUM_MAGIC = 0xb1b0afba;
const HEADER_SIZE = 12;
const RECORD_SIZE = 16;
const HEAD = 0x68656164;
const CMAP = 0x636d6170;
const KERN = 0x6b65726e;

type Table = { tag: number; offset: number; data: Uint8Array };

/** Rebuilds malformed legacy sfnt tables for browsers with strict OTS parsing. */
export class LegacyTrueTypeBuilder {
  readonly #source: Uint8Array;

  constructor(source: Uint8Array) {
    this.#source = source;
  }

  build(): Uint8Array<ArrayBuffer> | null {
    const directory = this.#readDirectory();
    if (!directory) return null;

    const { version, tables, byteLength, headOffset } = directory;
    const result = new Uint8Array(byteLength);
    const output = new DataView(result.buffer);
    output.setUint32(0, version);
    output.setUint16(4, tables.length);
    LegacyTrueTypeBuilder.#writeSearchFields(output, 6, tables.length, RECORD_SIZE);

    for (const [index, { tag, offset, data }] of tables.entries()) {
      // Legacy tables can overlap. Patch only their independent copies in the output.
      result.set(data, offset);
      const table = new DataView(result.buffer, offset, data.length);
      if (tag === HEAD) table.setUint32(8, 0);
      if (tag === CMAP) LegacyTrueTypeBuilder.#patchCmap(table);
      if (tag === KERN) LegacyTrueTypeBuilder.#patchKern(table);

      const record = HEADER_SIZE + index * RECORD_SIZE;
      output.setUint32(record, tag);
      output.setUint32(record + 4, LegacyTrueTypeBuilder.#checksum(table));
      output.setUint32(record + 8, offset);
      output.setUint32(record + 12, data.length);
    }

    output.setUint32(headOffset + 8, (CHECKSUM_MAGIC - LegacyTrueTypeBuilder.#checksum(output)) >>> 0);
    return result;
  }

  #readDirectory() {
    const source = this.#source;
    if (source.length < HEADER_SIZE) return null;
    const input = new DataView(source.buffer, source.byteOffset, source.byteLength);
    const version = input.getUint32(0);
    if (version !== SFNT_VERSION && version !== TRUE_VERSION) return null;

    const count = input.getUint16(4);
    let byteLength = HEADER_SIZE + count * RECORD_SIZE;
    if (!count || count > 128 || byteLength > source.length) return null;

    const tables: Table[] = [];
    let headOffset: number | undefined;
    for (let index = 0; index < count; index++) {
      const record = HEADER_SIZE + index * RECORD_SIZE;
      const tag = input.getUint32(record);
      const offset = input.getUint32(record + 8);
      const length = input.getUint32(record + 12);
      if (offset + length > source.length) return null;

      byteLength = Math.ceil(byteLength / 4) * 4;
      if (tag === HEAD) {
        if (length < 12) return null;
        headOffset = byteLength;
      }
      tables.push({ tag, offset: byteLength, data: source.subarray(offset, offset + length) });
      byteLength += length;
    }
    if (headOffset === undefined) return null;
    return { version, tables, byteLength, headOffset };
  }

  static #writeSearchFields(view: DataView, offset: number, count: number, recordSize: number) {
    const selector = count ? Math.floor(Math.log2(count)) : 0;
    const range = count ? 2 ** selector * recordSize : 0;
    view.setUint16(offset, range);
    view.setUint16(offset + 2, selector);
    view.setUint16(offset + 4, count * recordSize - range);
  }

  static #patchCmap(view: DataView) {
    if (view.byteLength < 4) return;
    const count = view.getUint16(2);
    if (4 + count * 8 > view.byteLength) return;
    for (let index = 0; index < count; index++) {
      const offset = view.getUint32(8 + index * 8);
      if (offset + 6 > view.byteLength) continue;
      const format = view.getUint16(offset);
      if (format === 0 || format === 2 || format === 4 || format === 6) view.setUint16(offset + 4, 0);
    }
  }

  static #patchKern(view: DataView) {
    if (view.byteLength < 4 || view.getUint16(0) !== 0) return;
    const count = view.getUint16(2);
    let offset = 4;
    for (let index = 0; index < count; index++) {
      if (offset + 6 > view.byteLength) return;
      const length = view.getUint16(offset + 2);
      if (length < 6 || offset + length > view.byteLength) return;
      const format = view.getUint8(offset + 4);
      if (format === 0 && length >= 14) {
        const pairs = view.getUint16(offset + 6);
        if (14 + pairs * 6 <= length) LegacyTrueTypeBuilder.#writeSearchFields(view, offset + 8, pairs, 6);
      }
      offset += length;
    }
  }

  static #checksum(view: DataView) {
    let total = 0;
    let offset = 0;
    for (; offset + 4 <= view.byteLength; offset += 4) total = (total + view.getUint32(offset)) >>> 0;
    // The last word is zero-padded for the checksum even when the table is unaligned.
    for (let shift = 24; offset < view.byteLength; shift -= 8, offset++) total += view.getUint8(offset) << shift;
    return total >>> 0;
  }
}
