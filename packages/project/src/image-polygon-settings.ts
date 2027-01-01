export type ProjectImagePolygon = { meshPoints: Uint16Array; meshTriangles: Uint8Array; points: Uint16Array; triangles: Uint8Array };
export type ProjectImageCrop = { height: number; width: number; x: number; y: number };
export type ProjectImageSource = { format: string; height: number; width: number };
export type ProjectImageSlice9 = { bottom: number; left: number; right: number; top: number };

export type ProjectImagePolygonSettings = {
  alphaCrop?: ProjectImageCrop;
  cropHasTransparency?: boolean;
  alphaThreshold: number;
  maxPointCount: number;
  minimalDistance: number;
  offset: number;
  polygons: ProjectImagePolygon[];
  polygonsApplied: boolean;
  colorMargin: boolean;
  meshesEnabled: boolean;
  slice9?: ProjectImageSlice9;
  transparentPadding: boolean;
  crop: ProjectImageCrop;
  source: ProjectImageSource;
};

export type ProjectImagePolygonSettingsInput = Omit<ProjectImagePolygonSettings, 'colorMargin' | 'meshesEnabled' | 'offset' | 'polygons' | 'transparentPadding'> & Partial<Pick<ProjectImagePolygonSettings, 'colorMargin' | 'meshesEnabled' | 'offset' | 'polygons' | 'transparentPadding'>>;

export type ImagePreparation = Pick<ProjectImagePolygonSettings, 'alphaThreshold' | 'minimalDistance' | 'maxPointCount'> & { generatePolygons: boolean };
export type PreparedImage = Pick<ProjectImagePolygonSettings, 'alphaCrop' | 'crop' | 'cropHasTransparency' | 'source'> & {
  offset?: number;
  polygons?: { points: number[]; triangles: number[] }[];
};

type SerializedProjectImagePolygonSettings = Omit<ProjectImagePolygonSettings, 'polygons'> & {
  polygons: { meshPoints?: number[]; meshTriangles?: number[]; points: number[]; triangles: number[] }[];
};

export const DEFAULT_IMAGE_POLYGON_SETTINGS: ProjectImagePolygonSettings = {
  alphaThreshold: 1, colorMargin: false, maxPointCount: 256, meshesEnabled: false, minimalDistance: 8, offset: 0, polygons: [], polygonsApplied: false, transparentPadding: false,
  crop: { height: 1, width: 1, x: 0, y: 0 }, source: { format: '', height: 1, width: 1 }
};

export function createQuadPolygonSettings(settings: Omit<ProjectImagePolygonSettingsInput, 'crop' | 'source'> & { crop?: ProjectImageCrop }, source: ProjectImageSource): ProjectImagePolygonSettings {
  const crop = settings.crop ?? { height: source.height, width: source.width, x: 0, y: 0 };
  return { ...settings, colorMargin: settings.colorMargin ?? false, crop, meshesEnabled: settings.meshesEnabled ?? false, source, offset: settings.offset ?? 0, polygons: [{ meshPoints: new Uint16Array(0), meshTriangles: new Uint8Array(0), points: new Uint16Array([crop.x, crop.y, crop.x + crop.width, crop.y, crop.x + crop.width, crop.y + crop.height, crop.x, crop.y + crop.height]), triangles: new Uint8Array([0, 1, 2, 0, 2, 3]) }], transparentPadding: settings.transparentPadding ?? false };
}

const validatePolygon = ({ meshPoints, meshTriangles, points, triangles }: ProjectImagePolygon) => {
  const pointCount = (points.length + meshPoints.length) / 2;
  const boundaryPointCount = points.length / 2;
  if (meshPoints.length % 2 || !Number.isInteger(pointCount) || boundaryPointCount < 3 || boundaryPointCount > 256 || pointCount > 256 || points.length % 2) throw new Error('Polygon point count is invalid.');
  if (triangles.length % 3 || Array.from(triangles).some((index) => index >= boundaryPointCount)) throw new Error('Triangle data is invalid.');
  if (meshTriangles.length % 3 || Array.from(meshTriangles).some((index) => index >= pointCount)) throw new Error('Mesh triangle data is invalid.');
};

const validateSettings = (settings: ProjectImagePolygonSettings) => {
  if (!Number.isInteger(settings.alphaThreshold) || settings.alphaThreshold < 0 || settings.alphaThreshold > 254) throw new Error('Alpha threshold is invalid.');
  if (!Number.isInteger(settings.maxPointCount) || settings.maxPointCount < 5 || settings.maxPointCount > 256) throw new Error('Max point count is invalid.');
  if (!Number.isInteger(settings.minimalDistance) || settings.minimalDistance < 1 || settings.minimalDistance > 256) throw new Error('Minimal distance is invalid.');
  if (!Number.isInteger(settings.offset) || settings.offset < 0 || settings.offset > 255) throw new Error('Polygon offset is invalid.');
  if (typeof settings.colorMargin !== 'boolean' || typeof settings.meshesEnabled !== 'boolean' || typeof settings.transparentPadding !== 'boolean' || (settings.colorMargin && settings.transparentPadding)) throw new Error('Image padding settings are invalid.');
  if (settings.cropHasTransparency !== undefined && typeof settings.cropHasTransparency !== 'boolean')
    throw new Error('Image transparency flag is invalid.');
  const { alphaCrop, crop, source } = settings;
  if (alphaCrop && (![alphaCrop.x, alphaCrop.y, alphaCrop.width, alphaCrop.height].every(Number.isInteger) ||
    alphaCrop.width < 1 || alphaCrop.height < 1 || alphaCrop.x < 0 || alphaCrop.y < 0 ||
    alphaCrop.x + alphaCrop.width > source.width || alphaCrop.y + alphaCrop.height > source.height))
    throw new Error('Original image crop is invalid.');
  if (!crop || ![crop.x, crop.y, crop.width, crop.height].every(Number.isInteger) || crop.width < 1 || crop.height < 1) throw new Error('Image crop is invalid.');
  if (!source || !Number.isInteger(source.width) || !Number.isInteger(source.height) || source.width < 1 || source.height < 1 || !source.format) throw new Error('Image source is invalid.');
  if (settings.slice9 && (!Object.values(settings.slice9).every(Number.isInteger) || settings.slice9.left < 0 || settings.slice9.right < 0 || settings.slice9.top < 0 || settings.slice9.bottom < 0 || settings.slice9.left + settings.slice9.right > crop.width || settings.slice9.top + settings.slice9.bottom > crop.height)) throw new Error('Slice 9 setting is invalid.');
  if (settings.meshesEnabled && settings.slice9) throw new Error('Meshes cannot be enabled for Slice 9 images.');
  if (!settings.polygons.length) throw new Error('Polygon count is invalid.');
  settings.polygons.forEach(validatePolygon);
};

const toUint16Array = (value: unknown): Uint16Array => {
  if (!Array.isArray(value) || value.some((item) => !Number.isInteger(item) || item < 0 || item > 0xffff)) throw new Error('Polygon data is invalid.');
  return new Uint16Array(value);
};

const toUint8Array = (value: unknown): Uint8Array => {
  if (!Array.isArray(value) || value.some((item) => !Number.isInteger(item) || item < 0 || item > 0xff)) throw new Error('Polygon data is invalid.');
  return new Uint8Array(value);
};

const deserializeTriangleIndices = (value: unknown, pointCount: number): Uint8Array => {
  if (!Array.isArray(value) || value.some((item) => !Number.isInteger(item) || item < 0 || item > 0x7fff)) throw new Error('Polygon data is invalid.');
  if (value.length % 3 === 0 && value.every((item) => item < pointCount)) return new Uint8Array(value);
  if (pointCount > 32) throw new Error('Triangle data is invalid.');
  const triangles = new Uint8Array(value.length * 3);
  value.forEach((triangle, index) => {
    const indices = [(triangle >>> 10) & 31, (triangle >>> 5) & 31, triangle & 31];
    if (indices.some((item) => item >= pointCount)) throw new Error('Triangle data is invalid.');
    triangles.set(indices, index * 3);
  });
  return triangles;
};

export function serializeProjectImagePolygonSettings(settings: ProjectImagePolygonSettings): Uint8Array {
  validateSettings(settings);
  const serialized: SerializedProjectImagePolygonSettings = {
    ...settings,
    polygons: settings.polygons.map(({ meshPoints, meshTriangles, points, triangles }) => ({ meshPoints: Array.from(meshPoints), meshTriangles: Array.from(meshTriangles), points: Array.from(points), triangles: Array.from(triangles) }))
  };
  return new TextEncoder().encode(JSON.stringify(serialized));
}

export function deserializeProjectImagePolygonSettings(data: Uint8Array): ProjectImagePolygonSettings {
  let serialized: SerializedProjectImagePolygonSettings;
  try {
    serialized = JSON.parse(new TextDecoder().decode(data)) as SerializedProjectImagePolygonSettings;
  } catch {
    throw new Error('Image polygon settings are invalid.');
  }
  const settings: ProjectImagePolygonSettings = {
    ...serialized,
    colorMargin: serialized.colorMargin ?? false,
    meshesEnabled: serialized.meshesEnabled ?? false,
    slice9: typeof serialized.slice9 === 'object' ? serialized.slice9 : undefined,
    transparentPadding: serialized.transparentPadding ?? false,
    polygons: serialized.polygons?.map(({ meshPoints, meshTriangles, points, triangles }) => {
      const polygonPoints = toUint16Array(points);
      return { meshPoints: toUint16Array(meshPoints ?? []), meshTriangles: toUint8Array(meshTriangles ?? []), points: polygonPoints, triangles: deserializeTriangleIndices(triangles, polygonPoints.length / 2) };
    })
  };
  validateSettings(settings);
  return settings;
}

export const getAlphaCrop = (pixels: { width: number; height: number; data: Uint8ClampedArray }, alphaThreshold: number) => {
  // ImageData can expose these fields through native accessors.
  const { width, height, data } = pixels;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] <= alphaThreshold) continue;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  return maxX < 0
    ? { height, width, x: 0, y: 0 }
    : { height: maxY - minY + 1, width: maxX - minX + 1, x: minX, y: minY };
};
