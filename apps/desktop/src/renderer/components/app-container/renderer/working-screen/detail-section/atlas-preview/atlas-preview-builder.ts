import type { ProjectImageMetadata } from '@manticore/project';
import type { AtlasAlgorithm, AtlasImage, AtlasLayout, DecodeSpriteCrop, ProjectTextureAtlasQuad } from '@manticore/project/types';
import type { AtlasOutputProgress } from 'atlas-output-pipeline';

import { mapImages } from '../../../../map-images';

import { decodeSprite, readSpriteCrop } from './decode-sprite';

type SourceImage = { id: number; metadata: ProjectImageMetadata };

type AtlasPreviewBuilderOptions = {
  useBrowserDecoder?: boolean;
  algorithm?: AtlasAlgorithm;
  atlasId: number;
  atlasIndex: number;
  signal?: AbortSignal;
  imageIds: readonly number[];
  projectPath: string;
  updateProgress: (atlasIndex: number, progress: number, localeKey: string, values?: Record<string, number>) => void;
};

type AtlasProjectApi = {
  loadImageMetadata: (projectPath: string, id: number) => Promise<ProjectImageMetadata>;
  loadImageSource: (projectPath: string, id: number) => Promise<ArrayBuffer>;
};

const packingInput = ({ id, metadata }: SourceImage): AtlasImage => {
  const { croppedWidth: width, croppedHeight: height, polygonSettings } = metadata;
  const { crop, offset, polygons, polygonsApplied, slice9 } = polygonSettings;
  if (!polygonsApplied || slice9) return { id, width, height };
  return {
    id, width, height,
    originX: crop.x + offset,
    originY: crop.y + offset,
    polygons: polygons.map(({ points }) => Array.from(points))
  };
};

let sequence = 0;

export class AtlasPreviewBuilder {
  readonly #jobId = String(++sequence);
  readonly #options: AtlasPreviewBuilderOptions;
  constructor(options: AtlasPreviewBuilderOptions) {
    this.#options = options;
  }

  async build(): Promise<void> {
    const { signal } = this.#options;
    signal?.throwIfAborted();
    const cancel = () => { void window.manticore?.cancelAtlas?.(this.#jobId); };
    signal?.addEventListener('abort', cancel);
    try {
      await this.#generate();
    } finally {
      signal?.removeEventListener('abort', cancel);
    }
  }

  async #generate(): Promise<void> {
    this.#projectApi();
    this.#updateProgress(0, 'details.atlasGenerationPreparing');
    this.#updateProgress(0.05, 'details.atlasGenerationLoadingImages');
    const images = await this.#loadImages();
    this.#updateProgress(0.15, 'details.atlasGenerationPacking');
    this.#options.signal?.throwIfAborted();
    const layout = await this.#packImages(images);
    this.#options.signal?.throwIfAborted();
    const { width, height } = layout;
    const quad: ProjectTextureAtlasQuad = {
      height, width, outdated: false,
      items: layout.items.map(({ id, localX, localY, polygonIndex, rotated, rotation, x, y }) =>
        ({ id, localX, localY, polygonIndex, rotated, rotation, x, y }))
    };
    const inputVersions: Record<number, string> = {};
    for (const { id, metadata } of images) {
      if (!metadata.atlasInputVersion) throw new Error(`Missing atlas input version for image ${id}`);
      inputVersions[id] = metadata.atlasInputVersion;
    }
    const { projectPath, atlasId } = this.#options;
    const report = ({ step }: AtlasOutputProgress) => {
      if (step === 'colorMargins') this.#updateProgress(0.55, 'details.atlasGenerationEncodingPng');
      if (step === 'png') this.#updateProgress(0.65, 'details.atlasGenerationEncodingWebp');
      if (step === 'webp') this.#updateProgress(0.9, 'details.atlasGenerationSaving');
    };
    const render = window.manticore?.renderSprites;
    if (!render) throw new Error('Native atlas rendering is unavailable.');
    this.#updateProgress(0.2, 'details.atlasGenerationDrawingPolygons');
    const formats = new Map(images.map(({ id, metadata }) => [id, metadata.format]));
    const { loadImageSource } = this.#projectApi();
    const { signal } = this.#options;
    const decode: DecodeSpriteCrop = async (crop) => {
      signal?.throwIfAborted();
      const format = formats.get(crop.id);
      if (!format) throw new Error('Unknown sprite source');
      this.#updateProgress(0.3, 'details.atlasGenerationPadding');
      const source = await loadImageSource(projectPath, crop.id);
      signal?.throwIfAborted();
      const { frame, premultiplied } = await decodeSprite(source, format);
      try {
        return await readSpriteCrop(frame, crop, premultiplied);
      } finally {
        frame.close();
      }
    };
    await render(projectPath, atlasId, quad, inputVersions, report, this.#jobId, decode, this.#options.useBrowserDecoder);
    this.#updateProgress(1, 'details.atlasGenerationSaving');
  }

  async #loadImages(): Promise<SourceImage[]> {
    const { imageIds, projectPath } = this.#options;
    const { loadImageMetadata } = this.#projectApi();
    return mapImages(imageIds, async (id) => {
      this.#options.signal?.throwIfAborted();
      return { id, metadata: await loadImageMetadata(projectPath, id) };
    });
  }

  async #packImages(images: readonly SourceImage[]): Promise<AtlasLayout> {
    const packAtlas = window.manticore?.packAtlas;
    if (!packAtlas) throw new Error('Native atlas packing is unavailable.');
    const layout = await packAtlas(
      images.map(packingInput),
      this.#options.algorithm ?? 'auto',
      (completePlacements) => {
        const requiredPlacements = 8;
        this.#updateProgress(0.15 + completePlacements / requiredPlacements * 0.05, 'details.atlasGenerationPackingProgress', { completePlacements, requiredPlacements });
      },
      this.#jobId
    );
    if (!layout) throw new Error('Texture atlas could not fit within a valid 4096 × 4096 power-of-two atlas. Split these images into multiple atlases.');
    return layout;
  }

  #projectApi(): AtlasProjectApi {
    const { loadImageMetadata, loadImageSource } = window.manticore ?? {};
    if (!loadImageMetadata || !loadImageSource) throw new Error('Texture atlas generation is unavailable.');
    return { loadImageMetadata, loadImageSource };
  }

  #updateProgress(progress: number, localeKey: string, values?: Record<string, number>) {
    this.#options.updateProgress(this.#options.atlasIndex, progress, localeKey, values);
  }
}
