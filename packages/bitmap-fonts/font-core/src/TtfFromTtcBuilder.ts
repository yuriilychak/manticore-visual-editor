import type { TableRecord } from './types';

/** Rebuild a standalone sfnt using the selected face's tables from a collection. */
export class TtfFromTtcBuilder {
  static readonly #TTC_TAG = 0x74746366; // 'ttcf'

  readonly #source: DataView;
  readonly #fontIndex: number;

  constructor(source: ArrayBuffer | DataView, fontIndex = 0) {
    this.#source = source instanceof DataView ? source : new DataView(source);
    this.#fontIndex = fontIndex;
  }

  static isTtcFile(buffer: ArrayBuffer | DataView): boolean {
    if (buffer.byteLength < 4) return false;
    const view = buffer instanceof DataView ? buffer : new DataView(buffer);
    return view.getUint32(0) === TtfFromTtcBuilder.#TTC_TAG;
  }

  build(): ArrayBuffer {
    const offset = this.#fontOffset();
    const tables = this.#readTableDirectory(offset);
    const headerSize = 12 + tables.length * 16;
    const buffer = new ArrayBuffer(this.#outputSize(headerSize, tables));
    const output = new DataView(buffer);
    this.#writeHeader(output, this.#source.getUint32(offset), tables.length);
    this.#writeTables(output, tables, headerSize);
    return buffer;
  }

  #fontOffset(): number {
    if (!TtfFromTtcBuilder.isTtcFile(this.#source)) throw new Error('Not a TTC file');
    const count = this.#source.getUint32(8);
    const index = this.#fontIndex;
    if (!Number.isInteger(index) || index < 0 || index >= count) {
      throw new Error(`Font index ${index} out of range (0–${count - 1})`);
    }
    return this.#source.getUint32(12 + index * 4);
  }

  #readTableDirectory(fontOffset: number): TableRecord[] {
    const count = this.#source.getUint16(fontOffset + 4);
    const records: TableRecord[] = [];
    let offset = fontOffset + 12;
    for (let i = 0; i < count; i++) {
      records.push({
        tag: this.#source.getUint32(offset),
        checkSum: this.#source.getUint32(offset + 4),
        offset: this.#source.getUint32(offset + 8),
        length: this.#source.getUint32(offset + 12)
      });
      offset += 16;
    }
    return records;
  }

  static #alignedSize(length: number): number {
    return Math.ceil(length / 4) * 4;
  }

  #outputSize(headerSize: number, tables: TableRecord[]): number {
    let size = headerSize;
    for (const table of tables) {
      if (table.offset + table.length > this.#source.byteLength) {
        throw new Error('TTC table extends beyond the collection.');
      }
      size += TtfFromTtcBuilder.#alignedSize(table.length);
    }
    return size;
  }

  #writeHeader(output: DataView, version: number, count: number): void {
    const entrySelector = count ? Math.floor(Math.log2(count)) : 0;
    const searchRange = 16 * 2 ** entrySelector;
    output.setUint32(0, version);
    output.setUint16(4, count);
    output.setUint16(6, searchRange);
    output.setUint16(8, entrySelector);
    output.setUint16(10, count * 16 - searchRange);
  }

  #writeTables(output: DataView, tables: TableRecord[], dataOffset: number): void {
    const { buffer, byteOffset, byteLength } = this.#source;
    const source = new Uint8Array(buffer, byteOffset, byteLength);
    const bytes = new Uint8Array(output.buffer);
    let recordOffset = 12;
    for (const table of tables) {
      output.setUint32(recordOffset, table.tag);
      output.setUint32(recordOffset + 4, table.checkSum);
      output.setUint32(recordOffset + 8, dataOffset);
      output.setUint32(recordOffset + 12, table.length);
      bytes.set(source.subarray(table.offset, table.offset + table.length), dataOffset);
      recordOffset += 16;
      dataOffset += TtfFromTtcBuilder.#alignedSize(table.length);
    }
  }
}
