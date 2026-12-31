/** Input pages contain straight RGBA8. The worker premultiplies sprite and font WebP textures once, after preview encoding. */
export interface AtlasPage {
  pixels: Uint8Array;
  width: number;
  height: number;
}

export interface AtlasSprite {
  x: number;
  y: number;
  width: number;
  height: number;
  scaleFix: boolean;
}

export type AtlasInput = AtlasPage &
  ({ marginsApplied: true; sprites?: never } | { marginsApplied: false; sprites: readonly AtlasSprite[] });

export type AtlasFormat = 'dxt5' | 'etc2';
export type EncodingStep = 'colorMargins' | 'png' | AtlasFormat;

export interface MarginProcessor {
  applyColorMargins(pixels: Uint8ClampedArray, width: number, sprites: readonly AtlasSprite[]): Promise<void>;
}

interface Encoders {
  encodePng(page: AtlasPage): Promise<Uint8Array>;
  compress(
    format: AtlasFormat,
    page: AtlasPage & { debug: boolean }
  ): Promise<{
    width: number;
    height: number;
    data: Uint8Array;
    debugRgba?: Uint8Array;
  }>;
}

export function validateAtlasPage(input: AtlasInput) {
  const { pixels, width, height, sprites } = input;
  if (
    ![width, height].every((value) => Number.isInteger(value) && value > 0 && value <= 65535) ||
    !(pixels instanceof Uint8Array) ||
    pixels.byteLength !== width * height * 4
  )
    throw new Error('Expected a tightly packed RGBA atlas');
  if (input.marginsApplied === true && sprites === undefined) return;
  if (input.marginsApplied !== false || !Array.isArray(sprites)) throw new Error('Invalid atlas margin settings');
  for (const sprite of sprites) {
    if (
      !sprite ||
      ![sprite.x, sprite.y, sprite.width, sprite.height].every(Number.isInteger) ||
      typeof sprite.scaleFix !== 'boolean' ||
      sprite.width < 1 ||
      sprite.height < 1 ||
      sprite.x < 2 ||
      sprite.y < 2 ||
      sprite.x + sprite.width + 2 > width ||
      sprite.y + sprite.height + 2 > height
    )
      throw new Error('Atlas sprite needs two pixels of padding on every edge');
  }
}

/** Mutates only the caller-owned working page. Preview builders retain the result for generation. */
export async function prepareAtlasPage(input: AtlasInput, processor: MarginProcessor) {
  validateAtlasPage(input);
  if (!input.sprites?.length) return;
  const { pixels, width, sprites } = input;
  await processor.applyColorMargins(
    new Uint8ClampedArray(pixels.buffer, pixels.byteOffset, pixels.length),
    width,
    sprites
  );
}

/** Encode a completed page. The storage transaction belongs to the caller. */
export async function encodeAtlasPage(
  input: AtlasPage & { marginsApplied: true; sprites?: never },
  encoders: Encoders,
  debug = false,
  onEncoded?: (step: 'png' | AtlasFormat) => void
) {
  validateAtlasPage(input);
  const { width, height, pixels } = input;
  const png = await encoders.encodePng({ width, height, pixels });
  onEncoded?.('png');
  async function encode(format: AtlasFormat) {
    const result = await encoders.compress(format, { width, height, pixels, debug });
    if (result.width !== width || result.height !== height) throw new Error(`Unexpected ${format} atlas dimensions`);
    const preview = debug ? result.debugRgba : undefined;
    if (debug && preview?.length !== pixels.length) throw new Error(`Invalid ${format} preview`);
    const previewPng = preview ? await encoders.encodePng({ width, height, pixels: preview }) : undefined;
    onEncoded?.(format);
    return { data: result.data, previewPng };
  }
  const dxt5 = await encode('dxt5');
  const etc2 = await encode('etc2');
  return { png, dxt5, etc2 };
}

export type AtlasOutputJob = AtlasInput & {
  assetId: number;
  name: string;
  subfolder?: string;
  includeCompressedPreviews?: boolean;
};

export type AtlasOutputMode = 'sprite' | 'font' | 'sprite-png' | 'variants' | 'sprite-webp' | 'font-webp';
export type AtlasOutputStep = EncodingStep | 'webp' | 'complete';
export interface AtlasOutputProgress {
  assetId: number;
  name: string;
  step: AtlasOutputStep;
  completed: number;
  total: number;
}

export function validateAtlasJobs(jobs: readonly AtlasOutputJob[]) {
  const destinations = new Set<string>();
  const safe = (value: string) =>
    typeof value === 'string' &&
    /^[a-zA-Z0-9_-]+$/.test(value) &&
    !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(value);
  for (const job of jobs) {
    const { assetId, name, subfolder, includeCompressedPreviews } = job;
    try {
      validateAtlasPage(job);
      if (
        !Number.isInteger(assetId) ||
        assetId < 0 ||
        assetId > 65535 ||
        !safe(name) ||
        (subfolder !== undefined && (typeof subfolder !== 'string' || !subfolder.split('/').every(safe))) ||
        (includeCompressedPreviews !== undefined && typeof includeCompressedPreviews !== 'boolean')
      )
        throw new Error('Invalid atlas destination or preview flag');
      const key = [assetId, subfolder, name].join('/').toLowerCase();
      if (destinations.has(key)) throw new Error('Duplicate atlas destination');
      destinations.add(key);
    } catch (error) {
      throw new Error(`Atlas ${assetId}/${name} validation: ${error}`);
    }
  }
}
