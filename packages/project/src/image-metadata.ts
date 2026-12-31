import type { ProjectImagePolygonSettings } from './image-polygon-settings';
import { DEFAULT_PROJECT_IMAGE_INFO, type ProjectImageInfo } from './image-info';

export type ProjectImageMetadata = {
  alphaPolygons: number[][];
  atlasInputVersion?: string;
  binarySize: number;
  croppedHeight: number;
  croppedWidth: number;
  croppedX: number;
  croppedY: number;
  format: string;
  hasTransparency: boolean;
  imageInfo?: ProjectImageInfo;
  polygonSettings: ProjectImagePolygonSettings;
  sourceHeight: number;
  sourceWidth: number;
  supportsTransparency: boolean;
};

const TRANSPARENCY_FORMATS = new Set(['avif', 'gif', 'png', 'svg+xml', 'webp']);

/** Image metadata is fully described by polygon settings; only the source size is read from disk. */
export function readProjectImageMetadata(
  binarySize: number,
  polygonSettings: ProjectImagePolygonSettings,
  imageInfo = DEFAULT_PROJECT_IMAGE_INFO
): ProjectImageMetadata {
  const { crop, source } = polygonSettings;
  const supportsTransparency = TRANSPARENCY_FORMATS.has(source.format);
  return {
    alphaPolygons: [],
    binarySize,
    croppedHeight: crop.height,
    croppedWidth: crop.width,
    croppedX: crop.x,
    croppedY: crop.y,
    format: source.format,
    hasTransparency: supportsTransparency,
    imageInfo,
    polygonSettings,
    sourceHeight: source.height,
    sourceWidth: source.width,
    supportsTransparency
  };
}
