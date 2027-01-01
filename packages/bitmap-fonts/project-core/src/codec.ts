import type { ComposeFont } from '@snowb/export-core/compositor';

import { packedAtlasKeys, RECOMPUTE_PLACEMENT } from './atlasUtils';
import type { AtlasKeyInputs, IProject } from './types';

class ProjectCodec {
  // Magic, format version, JSON byte length, then JSON and raw binary sections.
  readonly #magic = new Uint8Array([0x4d, 0x42, 0x46, 0x50]); // MBFP
  readonly #version = 3;
  readonly #headerLength = 9;
  readonly #encoder = new TextEncoder();
  readonly #decoder = new TextDecoder('utf-8', { fatal: true });

  getVersion(input: unknown): number {
    if (!(input instanceof ArrayBuffer) || input.byteLength < this.#headerLength) return 0;
    const bytes = new Uint8Array(input);
    return this.#magic.every((byte, index) => bytes[index] === byte) ? bytes[4] : 0;
  }

  #checkCacheVersion(project: IProject) {
    const cache = project.extensions?.glyphLayerCache;
    if (cache != null && cache.version !== this.#version) throw new Error('Unsupported bitmap font cache format');
  }

  #serialize(project: IProject) {
    this.#checkCacheVersion(project);
    const binaries: Uint8Array[] = [];
    let binaryLength = 0;
    const json = JSON.stringify(project, (_key, value: unknown) => {
      if (!(value instanceof ArrayBuffer) && !(value instanceof Uint8Array)) return value;
      const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
      const marker = { $binary: [binaryLength, bytes.byteLength] };
      binaries.push(bytes);
      binaryLength += bytes.byteLength;
      return marker;
    });
    if (!json) throw new Error('Project cannot be serialized');
    const metadata = this.#encoder.encode(json);
    const total = this.#headerLength + metadata.byteLength + binaryLength;
    if (metadata.byteLength > 0xffffffff || total > 0xffffffff) throw new RangeError('Project file is too large');
    return { metadata, binaries, binaryLength, total };
  }

  #join(output: Uint8Array, binaries: Uint8Array[], offset: number) {
    for (const bytes of binaries) {
      output.set(bytes, offset);
      offset += bytes.byteLength;
    }
    return output;
  }

  encode(project: IProject): Uint8Array {
    const { metadata, binaries, total } = this.#serialize(project);
    const output = new Uint8Array(total);
    output.set(this.#magic);
    output[4] = this.#version;
    new DataView(output.buffer).setUint32(5, metadata.byteLength, true);
    output.set(metadata, this.#headerLength);
    return this.#join(output, binaries, this.#headerLength + metadata.byteLength);
  }

  async save(project: IProject, compose?: ComposeFont) {
    if (!compose) return this.encode(project);
    const { metadata, binaries, binaryLength, total } = this.#serialize(project);
    const request = new Uint8Array(4 + metadata.length);
    new DataView(request.buffer).setUint32(0, binaryLength, true);
    request.set(metadata, 4);
    // Snapshot borrowed views before yielding to IPC. The editor can replace
    // an image while the native worker checks this save.
    const output = this.#join(new Uint8Array(total), binaries, total - binaryLength);
    const [prefix] = await compose('encodeProject', [request]);
    if (prefix.length !== total - binaryLength) throw new Error('Invalid bitmap font project header');
    output.set(prefix);
    return output;
  }

  async open(buffer: ArrayBuffer, compose?: ComposeFont) {
    if (!compose) return this.decode(buffer);
    // Bound the transfer to the declared prefix. Rust checks its actual length
    // and all binary references against the complete file size.
    const size = buffer.byteLength;
    if (size > 0xffffffff) throw new RangeError('Project file is too large');
    const length =
      size < this.#headerLength ? size : Math.min(size, this.#headerLength + new DataView(buffer).getUint32(5, true));
    const request = new Uint8Array(4 + length);
    new DataView(request.buffer).setUint32(0, size, true);
    request.set(new Uint8Array(buffer, 0, length), 4);
    const [metadata] = await compose('decodeProject', [request]);
    return this.#hydrate(metadata, new Uint8Array(buffer), length);
  }

  decode(buffer: ArrayBuffer): IProject {
    if (this.getVersion(buffer) !== this.#version)
      throw new Error(`Unsupported bitmap font project. Expected MBFP version ${this.#version}.`);
    const bytes = new Uint8Array(buffer);
    const jsonLength = new DataView(buffer).getUint32(5, true);
    const binaryStart = this.#headerLength + jsonLength;
    if (binaryStart > bytes.byteLength) throw new Error('Truncated bitmap font project');
    return this.#hydrate(bytes.subarray(this.#headerLength, binaryStart), bytes, binaryStart);
  }

  #hydrate(metadata: Uint8Array, bytes: Uint8Array, binaryStart: number): IProject {
    const project = JSON.parse(this.#decoder.decode(metadata), (_key, value: unknown) => {
      if (
        !value ||
        typeof value !== 'object' ||
        Array.isArray(value) ||
        Object.keys(value).length !== 1 ||
        !('$binary' in value)
      )
        return value;
      const range = value.$binary;
      if (!Array.isArray(range) || range.length !== 2 || !range.every(Number.isSafeInteger)) {
        throw new Error('Invalid bitmap font binary reference');
      }
      const [offset, length] = range as number[];
      if (offset < 0 || length < 0 || offset > bytes.byteLength - binaryStart - length) {
        throw new Error('Bitmap font binary reference is out of bounds');
      }
      return bytes.slice(binaryStart + offset, binaryStart + offset + length);
    }) as IProject;
    if (!project || typeof project !== 'object' || Array.isArray(project))
      throw new Error('Invalid bitmap font project');
    this.#checkCacheVersion(project);
    // Earlier v3 snapshots embedded the entire atlas input as a JSON string.
    const packed = project.extensions?.glyphLayerCache?.packed;
    if (packed && typeof packed.key === 'string') {
      const inputs = JSON.parse(packed.key) as AtlasKeyInputs;
      Object.assign(packed, packedAtlasKeys(inputs, RECOMPUTE_PLACEMENT));
    }
    return project;
  }

  isBitmapFontProjectFile(input: unknown): boolean {
    return this.getVersion(input) === this.#version;
  }
}

export const projectCodec = new ProjectCodec();
