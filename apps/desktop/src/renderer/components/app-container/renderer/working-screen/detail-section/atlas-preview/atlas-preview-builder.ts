import type { ProjectImageMetadata } from '@manticore/project';
import type { ProjectTextureAtlasQuad } from '@manticore/project/types';
import type { AtlasOutputJob, AtlasOutputProgress } from 'atlas-output-pipeline';
import { type AtlasLayout, packAtlasImagesWithPolygons } from 'atlas-packer';

import { mapImages } from '../../../../map-images';

import type { AtlasDraw, SurfaceRequest, SurfaceResult } from './atlas-surface';
import { decodeSprite } from './decode-sprite';

type SourceImage = { id: number; metadata: ProjectImageMetadata };

type AtlasPreviewBuilderOptions = {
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
  saveTextureAtlas: (projectPath: string, id: number, job: AtlasOutputJob, quad: ProjectTextureAtlasQuad, progress: (event: AtlasOutputProgress) => void, inputVersions: Record<number, string>, jobId: string) => Promise<unknown>;
};

const send = <T = void>(worker: Worker, request: SurfaceRequest) =>
  new Promise<T>((resolve, reject) => {
    worker.onmessage = ({ data }) => data?.error ? reject(new Error(data.error)) : resolve(data);
    worker.onerror = (event) => reject(new Error(event.message));
    worker.onmessageerror = () => reject(new Error('Failed to read atlas worker response.'));
    worker.postMessage(request, request.type === 'draw' ? request.images.map(({ frame }) => frame) : []);
  });

const toAtlasPolygons = ({ polygonSettings: { crop, offset, polygons, polygonsApplied, slice9 } }: ProjectImageMetadata) => {
  if (!polygonsApplied || slice9) return undefined;
  const normalized = polygons.map(({ points }) => Float32Array.from(points, (point, index) => point - (index % 2 ? crop.y : crop.x) - offset));
  const valid = normalized.filter((points) => {
    if (points.length < 6) return false;
    let area = 0;
    for (let index = 0; index < points.length; index += 2) {
      const next = (index + 2) % points.length;
      area += points[index] * points[next + 1] - points[next] * points[index + 1];
    }
    return area !== 0;
  });
  if (!valid.length || valid.length !== normalized.length) throw new Error('Cannot pack degenerate polygons.');
  return valid;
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
    const rotationFixIds = new Set<number>();
    for (const { id, metadata } of images) {
      if (!metadata.atlasInputVersion) throw new Error(`Missing atlas input version for image ${id}`);
      inputVersions[id] = metadata.atlasInputVersion;
      const { transparentPadding, polygonsApplied } = metadata.polygonSettings;
      if (transparentPadding && !polygonsApplied) rotationFixIds.add(id);
    }
    const { projectPath, atlasId } = this.#options;
    const report = ({ step }: AtlasOutputProgress) => {
      if (step === 'colorMargins') this.#updateProgress(0.55, 'details.atlasGenerationEncodingPng');
      if (step === 'png') this.#updateProgress(0.65, 'details.atlasGenerationEncodingWebp');
      if (step === 'webp') this.#updateProgress(0.9, 'details.atlasGenerationSaving');
    };
    const render = window.manticore?.renderSprites;
    if (render && images.every(({ metadata }) =>
      ['png', 'webp', 'jpeg', 'jpg', 'bmp'].includes(metadata.format) && !metadata.polygonSettings.transparentPadding
    )) {
      this.#updateProgress(0.2, 'details.atlasGenerationDrawingPolygons');
      if (await render(projectPath, atlasId, quad, inputVersions, report, this.#jobId)) {
        this.#updateProgress(1, 'details.atlasGenerationSaving');
        return;
      }
    }
    this.#options.signal?.throwIfAborted();
    const { data, sprites } = await this.#drawAtlas(images, layout);
    this.#options.signal?.throwIfAborted();
    for (const [index, item] of layout.items.entries()) {
      if (!rotationFixIds.has(item.id)) continue;
      const rect = sprites[index];
      const checkPixel = (x: number, y: number) => {
        if (data[(y * width + x) * 4 + 3] !== 0) throw new Error(`Missing transparent rotation border for image ${item.id}`);
      };
      for (let x = rect.x - 1; x <= rect.x + rect.width; x++) {
        checkPixel(x, rect.y - 1);
        checkPixel(x, rect.y + rect.height);
      }
      for (let y = rect.y; y < rect.y + rect.height; y++) {
        checkPixel(rect.x - 1, y);
        checkPixel(rect.x + rect.width, y);
      }
    }
    const page = { width, height, pixels: new Uint8Array(data.buffer, data.byteOffset, data.length) };
    this.#updateProgress(0.45, 'details.atlasGenerationPadding');
    await this.#projectApi().saveTextureAtlas(
      projectPath,
      atlasId,
      { ...page, assetId: atlasId, name: 'atlas', marginsApplied: false, sprites },
      quad,
      report,
      inputVersions,
      this.#jobId
    );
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
    const { packPolygons, packQuad } = window.manticore ?? {};
    let packingError = '';
    const layout = await packAtlasImagesWithPolygons(
      images.map(({ id, metadata }) => ({ height: metadata.croppedHeight, id, polygons: toAtlasPolygons(metadata), width: metadata.croppedWidth })),
      {
        signal: this.#options.signal,
        packPolygons: packPolygons && ((side, polygons, progress) => packPolygons(side, polygons, progress, this.#jobId)),
        packQuad: packQuad && ((rectangles) => packQuad(rectangles, this.#jobId)),
        onError: (message) => { packingError = message; },
        onProgress: (completePlacements, requiredPlacements) => this.#updateProgress(0.15 + completePlacements / requiredPlacements * 0.05, 'details.atlasGenerationPackingProgress', { completePlacements, requiredPlacements })
      }
    );
    if (!layout) throw new Error(packingError ? `Polygon packing failed. ${packingError}` : 'Texture atlas could not fit within a valid 4096 × 4096 power-of-two atlas. Split these images into multiple atlases.');
    return layout;
  }

  async #drawAtlas(images: readonly SourceImage[], layout: AtlasLayout): Promise<SurfaceResult> {
    const { width, height, items } = layout;
    const { loadImageSource } = this.#projectApi();
    const byId = new Map(images.map(({ id, metadata }) => [id, metadata]));
    const worker = typeof Worker === 'undefined' ? null : new (await import('./atlas-surface-worker?worker')).default();
    const surface = worker ? null : await (await import('./atlas-surface')).AtlasSurface.create(width, height);
    try {
      if (worker) await send(worker, { type: 'start', width, height });
      // Keep compositing order deterministic and reuse a decode for adjacent polygon pieces.
      let index = 0;
      while (index < items.length) {
        this.#options.signal?.throwIfAborted();
        const groups: AtlasDraw['placements'][] = [];
        let pixels = 0;
        while (index < items.length && groups.length < 4) {
          const { sourceWidth, sourceHeight } = byId.get(items[index].id)!;
          const size = sourceWidth * sourceHeight;
          // Keep at most 16 MiB of decoded RGBA in flight, or one larger image.
          if (groups.length && pixels + size > 4096 * 1024) break;
          pixels += size;
          const start = index++;
          while (index < items.length && items[index].id === items[start].id) index++;
          groups.push(items.slice(start, index));
        }
        const opened: VideoFrame[] = [];
        try {
          const batch = await mapImages(groups, async (placements) => {
            const id = placements[0].id;
            const metadata = byId.get(id)!;
            const source = await loadImageSource(this.#options.projectPath, id);
            const { frame, premultiplied } = await decodeSprite(source, metadata.format);
            opened.push(frame);
            return { frame, premultiplied, placements, settings: metadata.polygonSettings };
          });
          if (worker) await send(worker, { type: 'draw', images: batch });
          else await surface!.draw(batch);
        } finally {
          opened.forEach((frame) => frame.close());
        }
        this.#updateProgress(0.2 + index / items.length * 0.2, 'details.atlasGenerationDrawingPolygons');
      }
      return worker ? await send<SurfaceResult>(worker, { type: 'finish' }) : surface!.finish();
    } finally {
      worker?.terminate();
    }
  }

  #projectApi(): AtlasProjectApi {
    const { loadImageMetadata, loadImageSource, saveTextureAtlas } = window.manticore ?? {};
    if (!loadImageMetadata || !loadImageSource || !saveTextureAtlas) throw new Error('Texture atlas generation is unavailable.');
    return { loadImageMetadata, loadImageSource, saveTextureAtlas };
  }

  #updateProgress(progress: number, localeKey: string, values?: Record<string, number>) {
    this.#options.updateProgress(this.#options.atlasIndex, progress, localeKey, values);
  }
}
