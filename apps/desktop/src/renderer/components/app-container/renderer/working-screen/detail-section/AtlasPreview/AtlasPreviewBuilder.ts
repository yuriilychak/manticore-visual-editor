import type { ProjectImageMetadata } from '@manticore/project';
import type { ProjectTextureAtlasFiles, ProjectTextureAtlasQuad } from '@manticore/project/types';
import { encodeAtlasPage, prepareAtlasPage } from 'atlas-output-pipeline';
import { type AtlasLayout, packAtlasImagesWithPolygons } from 'atlas-packer';
import { createTextureAtlasClusterizer, type TextureAtlasSprite } from 'texture-atlas-clusterizer';
import { createTextureCompressor } from 'texture-compressor';

import { atlasEncoders } from '../atlasEncoders';

type SourceImage = { id: number; metadata: ProjectImageMetadata; source: ArrayBuffer };
type PolygonBounds = { height: number; maxX: number; maxY: number; minX: number; minY: number; width: number };
type Png = { data: ArrayBuffer; url: string };
type DrawnAtlas = { canvas: OffscreenCanvas; context: OffscreenCanvasRenderingContext2D; quad: ProjectTextureAtlasQuad; sprites: TextureAtlasSprite[] };

type AtlasPreviewBuilderOptions = {
  atlasId: number;
  atlasIndex: number;
  imageIds: readonly number[];
  projectPath: string;
  updateProgress: (atlasIndex: number, progress: number, localeKey: string, values?: Record<string, number>) => void;
};

type AtlasProjectApi = {
  loadImageMetadata: (projectPath: string, id: number) => Promise<ProjectImageMetadata>;
  loadImageSource: (projectPath: string, id: number) => Promise<ArrayBuffer>;
  saveTextureAtlas: (projectPath: string, id: number, files: ProjectTextureAtlasFiles, quad: ProjectTextureAtlasQuad) => Promise<unknown>;
};

const getPolygonBounds = (points: Uint16Array | undefined, crop: { height: number; width: number; x: number; y: number }, offset = 0): PolygonBounds => {
  if (!points?.length) return { height: crop.height, maxX: crop.width, maxY: crop.height, minX: 0, minY: 0, width: crop.width };
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let index = 0; index < points.length; index += 2) {
    const x = points[index] - crop.x - offset, y = points[index + 1] - crop.y - offset;
    minX = Math.min(minX, x); minY = Math.min(minY, y);
    maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
  }
  return { height: maxY - minY, maxX, maxY, minX, minY, width: maxX - minX };
};

const getMimeType = (format: string) => format === 'svg+xml' ? 'image/svg+xml' : `image/${format}`;

const toAtlasPolygons = ({ polygonSettings: { crop, offset, polygons, polygonsApplied } }: ProjectImageMetadata) => {
  if (!polygonsApplied) return undefined;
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
  return valid.length ? valid : undefined;
};

const toArrayBuffer = (data: Uint8Array): ArrayBuffer => data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;

export class AtlasPreviewBuilder {
  readonly #options: AtlasPreviewBuilderOptions;
  constructor(options: AtlasPreviewBuilderOptions) {
    this.#options = options;
  }

  async build(): Promise<{ png: Png; quad: ProjectTextureAtlasQuad }> {
    this.#projectApi();
    this.#updateProgress(0, 'details.atlasGenerationPreparing');
    this.#updateProgress(0.05, 'details.atlasGenerationLoadingImages');
    const images = await this.#loadImages();
    this.#updateProgress(0.15, 'details.atlasGenerationPacking');
    const layout = await this.#packImages(images);
    const { canvas, context, sprites, quad } = await this.#drawAtlas(images, layout);
    const { width, height } = canvas;
    const { data } = context.getImageData(0, 0, width, height);
    const page = { width, height, pixels: new Uint8Array(data.buffer, data.byteOffset, data.length) };
    this.#updateProgress(0.45, 'details.atlasGenerationPadding');
    const clusterizer = await createTextureAtlasClusterizer();
    try {
      await prepareAtlasPage({ ...page, marginsApplied: false, sprites }, clusterizer);
    } finally {
      clusterizer.terminate();
    }
    this.#updateProgress(0.55, 'details.atlasGenerationEncodingPng');
    const { png, dxt5, etc2 } = await encodeAtlasPage(
      { ...page, marginsApplied: true },
      atlasEncoders(await createTextureCompressor()),
      true,
      (step) => {
        if (step === 'png') this.#updateProgress(0.65, 'details.atlasGenerationCompressingDxt5');
        if (step === 'dxt5') this.#updateProgress(0.8, 'details.atlasGenerationCompressingEtc2');
      }
    );
    if (!dxt5.previewPng || !etc2.previewPng) throw new Error('Missing compressed atlas previews');
    this.#updateProgress(0.9, 'details.atlasGenerationSaving');
    const files = {
      png: toArrayBuffer(png),
      dxt5: toArrayBuffer(dxt5.data),
      dxt5Preview: toArrayBuffer(dxt5.previewPng),
      etc2: toArrayBuffer(etc2.data),
      etc2Preview: toArrayBuffer(etc2.previewPng)
    };
    await this.#projectApi().saveTextureAtlas(this.#options.projectPath, this.#options.atlasId, files, quad);
    this.#updateProgress(1, 'details.atlasGenerationSaving');
    const url = URL.createObjectURL(new Blob([files.png], { type: 'image/png' }));
    return { png: { data: files.png, url }, quad };
  }

  async #loadImages(): Promise<SourceImage[]> {
    const { imageIds, projectPath } = this.#options;
    const { loadImageMetadata, loadImageSource } = this.#projectApi();
    return Promise.all(imageIds.map(async (id): Promise<SourceImage> => ({
      id,
      metadata: await loadImageMetadata(projectPath, id),
      source: await loadImageSource(projectPath, id)
    })));
  }

  async #packImages(images: readonly SourceImage[]): Promise<AtlasLayout> {
    let packingError = '';
    const layout = await packAtlasImagesWithPolygons(
      images.map(({ id, metadata }) => ({ height: metadata.croppedHeight, id, polygons: toAtlasPolygons(metadata), width: metadata.croppedWidth })),
      {
        onError: (message) => { packingError = message; },
        onProgress: (completePlacements, requiredPlacements) => this.#updateProgress(0.15 + completePlacements / requiredPlacements * 0.05, 'details.atlasGenerationPackingProgress', { completePlacements, requiredPlacements })
      }
    );
    if (!layout) throw new Error(packingError ? `Polygon packing failed. ${packingError}` : 'Texture atlas could not fit within a valid 4096 × 4096 power-of-two atlas. Split these images into multiple atlases.');
    return layout;
  }

  async #drawAtlas(images: readonly SourceImage[], layout: AtlasLayout): Promise<DrawnAtlas> {
    const canvas = new OffscreenCanvas(layout.width, layout.height);
    const context = canvas.getContext('2d', { alpha: true });
    if (!context) throw new Error('Could not create texture atlas image.');
    const bitmaps = new Map(await Promise.all(images.map(async (image) => [image.id, await createImageBitmap(new Blob([image.source], { type: getMimeType(image.metadata.format) }))] as const)));
    const imagesById = new Map(images.map((image) => [image.id, image]));
    const sprites: TextureAtlasSprite[] = [];
    try {
      for (const [index, placement] of layout.items.entries()) {
        this.#updateProgress(0.2 + index / layout.items.length * 0.2, 'details.atlasGenerationDrawingPolygons');
        const image = imagesById.get(placement.id)!;
        const bitmap = bitmaps.get(image.id)!;
        const { crop, offset } = image.metadata.polygonSettings;
        const rotation = placement.rotation ?? (placement.rotated ? 90 : 0);
        const polygon = placement.polygonIndex == null ? undefined : image.metadata.polygonSettings.polygons[placement.polygonIndex];
        const bounds = getPolygonBounds(polygon?.points, crop, offset);
        context.save();
        if (rotation === 90) context.translate(placement.x + bounds.maxY, placement.y - bounds.minX);
        else if (rotation === 180) context.translate(placement.x + bounds.maxX, placement.y + bounds.maxY);
        else if (rotation === 270) context.translate(placement.x - bounds.minY, placement.y + bounds.maxX);
        else context.translate(placement.x - bounds.minX, placement.y - bounds.minY);
        if (rotation) context.rotate(rotation * Math.PI / 180);
        context.beginPath();
        if (polygon) {
          for (let pointIndex = 0; pointIndex < polygon.points.length; pointIndex += 2) {
            const x = polygon.points[pointIndex] - crop.x - offset, y = polygon.points[pointIndex + 1] - crop.y - offset;
            if (pointIndex === 0) context.moveTo(x, y);
            else context.lineTo(x, y);
          }
          context.closePath();
        } else context.rect(0, 0, crop.width, crop.height);
        context.clip();
        context.drawImage(bitmap, crop.x, crop.y, crop.width, crop.height, 0, 0, crop.width, crop.height);
        context.restore();
        sprites.push({ height: rotation % 180 === 0 ? bounds.height : bounds.width, scaleFix: image.metadata.polygonSettings.colorMargin, width: rotation % 180 === 0 ? bounds.width : bounds.height, x: placement.x, y: placement.y });
      }
    } finally { bitmaps.forEach((bitmap) => bitmap.close()); }
    return {
      canvas,
      context,
      quad: { height: layout.height, items: layout.items.map(({ id, localX, localY, polygonIndex, rotated, rotation, x, y }) => ({ id, localX, localY, polygonIndex, rotated, rotation, x, y })), outdated: false, width: layout.width },
      sprites
    };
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
