import type { IProject } from '../../projectData';

// Magic, format version, JSON byte length, then JSON and raw binary sections.
const MAGIC = new Uint8Array([0x4d, 0x42, 0x46, 0x50]); // MBFP
export const VERSION = 3;
const HEADER_LENGTH = 9;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

export function getVersion(input: unknown): number {
  if (!(input instanceof ArrayBuffer) || input.byteLength < HEADER_LENGTH) return 0;
  const bytes = new Uint8Array(input);
  return MAGIC.every((byte, index) => bytes[index] === byte) ? bytes[4] : 0;
}

function checkCacheVersion(project: IProject) {
  const cache = project.extensions?.glyphLayerCache;
  if (cache != null && cache.version !== VERSION) throw new Error('Unsupported bitmap font cache format');
}

export function encodeProject(project: IProject): Uint8Array {
  checkCacheVersion(project);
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
  const metadata = encoder.encode(json);
  const total = HEADER_LENGTH + metadata.byteLength + binaryLength;
  if (metadata.byteLength > 0xffffffff || total > 0xffffffff) throw new RangeError('Project file is too large');
  const output = new Uint8Array(total);
  output.set(MAGIC);
  output[4] = VERSION;
  new DataView(output.buffer).setUint32(5, metadata.byteLength, true);
  output.set(metadata, HEADER_LENGTH);
  let offset = HEADER_LENGTH + metadata.byteLength;
  for (const bytes of binaries) {
    output.set(bytes, offset);
    offset += bytes.byteLength;
  }
  return output;
}

export function decodeProject(buffer: ArrayBuffer): IProject {
  if (getVersion(buffer) !== VERSION) throw new Error('Unsupported bitmap font project format');
  const bytes = new Uint8Array(buffer);
  const jsonLength = new DataView(buffer).getUint32(5, true);
  const binaryStart = HEADER_LENGTH + jsonLength;
  if (binaryStart > bytes.byteLength) throw new Error('Truncated bitmap font project');
  const project = JSON.parse(decoder.decode(bytes.subarray(HEADER_LENGTH, binaryStart)), (_key, value: unknown) => {
    if (
      !value ||
      typeof value !== 'object' ||
      Array.isArray(value) ||
      Object.keys(value).length !== 1 ||
      !('$binary' in value)
    )
      return value;
    const range = (value as { $binary: unknown }).$binary;
    if (!Array.isArray(range) || range.length !== 2 || !range.every(Number.isSafeInteger)) {
      throw new Error('Invalid bitmap font binary reference');
    }
    const [offset, length] = range as number[];
    if (offset < 0 || length < 0 || offset > bytes.byteLength - binaryStart - length) {
      throw new Error('Bitmap font binary reference is out of bounds');
    }
    return bytes.slice(binaryStart + offset, binaryStart + offset + length);
  }) as IProject;
  if (!project || typeof project !== 'object' || Array.isArray(project)) throw new Error('Invalid bitmap font project');
  checkCacheVersion(project);
  return project;
}
