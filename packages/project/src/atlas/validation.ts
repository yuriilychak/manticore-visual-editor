import type { AtlasInput, AtlasOutputJob } from '../types';
import { isU16, isU32 } from '../validation';

export function validateAtlasPage(input: AtlasInput) {
  const { pixels, width, height, sprites } = input;
  if (
    ![width, height].every((value) => isU16(value) && value > 0) ||
    !(pixels instanceof Uint8Array) ||
    pixels.byteLength !== width * height * 4
  )
    throw new Error('Expected a tightly packed RGBA atlas');
  if (input.marginsApplied === true && sprites === undefined) return;
  if (input.marginsApplied !== false || !Array.isArray(sprites)) throw new Error('Invalid atlas margin settings');
  for (const sprite of sprites) {
    if (
      !sprite ||
      ![sprite.x, sprite.y, sprite.width, sprite.height].every(isU16) ||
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

const isSafePathSegment = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^[a-zA-Z0-9_-]+$/.test(value) &&
  !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(value);

export function validateAtlasJobs(jobs: readonly AtlasOutputJob[]) {
  const destinations = new Set<string>();
  for (const job of jobs) {
    const { assetId, name, subfolder, includeCompressedPreviews } = job;
    try {
      validateAtlasPage(job);
      if (
        !isU32(assetId) ||
        !isSafePathSegment(name) ||
        (subfolder !== undefined && (typeof subfolder !== 'string' || !subfolder.split('/').every(isSafePathSegment))) ||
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
