import { createQuadPolygonSettings, type ProjectImageCrop, type ProjectImagePolygonSettings, type ProjectImagePolygonSettingsInput, type ProjectImageSlice9 } from '@manticore/project/image-polygon-settings';
import { DelaunayTriangulation } from 'delaunay-triangulation';
import { type ImageConfig, ImagePolygonizer, PolygonData } from 'image-polygonizer';

export const cropHasTransparency = async (source: ArrayBuffer, format: string, crop: ProjectImageCrop): Promise<boolean> => {
  const bitmap = await createImageBitmap(new Blob([source], { type: `image/${format}` }));
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('Could not inspect image alpha.');
    context.drawImage(bitmap, 0, 0);
    const left = Math.max(0, crop.x);
    const top = Math.max(0, crop.y);
    const right = Math.min(bitmap.width, crop.x + crop.width);
    const bottom = Math.min(bitmap.height, crop.y + crop.height);
    if (right <= left || bottom <= top) return false;
    const { data } = context.getImageData(left, top, right - left, bottom - top);
    for (let index = 3; index < data.length; index += 4) if (data[index] < 255) return true;
    return false;
  } finally {
    bitmap.close();
  }
};

export const loadCroppedHasTransparency = async (
  projectPath: string,
  id: number,
  format: string,
  crop: ProjectImageCrop,
  request: { active: boolean }
): Promise<boolean> => {
  try {
    const source = await window.manticore?.loadImageSource?.(projectPath, id);
    if (!request.active || !source) return false;
    return request.active && await cropHasTransparency(source, format, crop);
  } catch {
    return false;
  }
};

export const createTriangulatedPolygons = async (
  polygonizer: ImagePolygonizer,
  polygons: readonly Uint16Array[]
) => {
  const indicesByPolygon = await polygonizer.triangulate(polygons);

  return polygons.map((points, index) => {
    const indices = indicesByPolygon[index];
    const triangles = Uint8Array.from(indices);
    return { meshPoints: new Uint16Array(0), meshTriangles: new Uint8Array(0), points, triangles };
  });
};

export const removeMeshPoints = async (settings: ProjectImagePolygonSettings) => {
  const triangulation = await DelaunayTriangulation.create();
  return settings.polygons.map(({ points }) => {
    const boundary = Array.from({ length: points.length / 2 }, (_, index) => ({ x: points[index * 2], y: points[index * 2 + 1] }));
    const triangles = Uint8Array.from(triangulation.triangulate(boundary, []));
    return { meshPoints: new Uint16Array(0), meshTriangles: new Uint8Array(0), points, triangles };
  });
};

export const toEditorPoints = (points: Uint16Array, offset: number) => Int16Array.from(points, (point) => point - offset);

export const toStoredPoints = (points: Int16Array, offset: number) => Uint16Array.from(points, (point) => point + offset);

export const getPolygonOffset = (polygons: readonly Int16Array[]) => {
  let minimum = 0;
  for (const points of polygons) for (const point of points) minimum = Math.min(minimum, point);
  return -minimum;
};

const getCropBounds = (pixels: ImageData, alphaThreshold: number) => {
  let minX = pixels.width;
  let minY = pixels.height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < pixels.height; y++) {
    for (let x = 0; x < pixels.width; x++) {
      if (pixels.data[(y * pixels.width + x) * 4 + 3] <= alphaThreshold) continue;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  return maxX < 0
    ? { height: pixels.height, width: pixels.width, x: 0, y: 0 }
    : { height: maxY - minY + 1, width: maxX - minX + 1, x: minX, y: minY };
};

const createCropCanvas = (sourceBitmap: ImageBitmap, alphaThreshold: number) => {
  const sourceCanvas = document.createElement('canvas');
  sourceCanvas.width = sourceBitmap.width;
  sourceCanvas.height = sourceBitmap.height;
  const sourceContext = sourceCanvas.getContext('2d', { willReadFrequently: true });
  if (!sourceContext) throw new Error('Could not crop image.');
  sourceContext.drawImage(sourceBitmap, 0, 0);
  const { height, width, x, y } = getCropBounds(sourceContext.getImageData(0, 0, sourceBitmap.width, sourceBitmap.height), alphaThreshold);
  const cropCanvas = document.createElement('canvas');
  cropCanvas.width = width;
  cropCanvas.height = height;
  const cropContext = cropCanvas.getContext('2d', { willReadFrequently: true });
  if (!cropContext) throw new Error('Could not crop image.');
  cropContext.drawImage(sourceBitmap, x, y, width, height, 0, 0, width, height);
  return { crop: { height, width, x, y }, cropCanvas };
};

export const getPolygonCrop = (polygons: readonly ArrayLike<number>[], offset = 0, origin: ProjectImageCrop = { height: 1, width: 1, x: 0, y: 0 }): ProjectImageCrop => {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const points of polygons) for (let index = 0; index < points.length; index += 2) {
    minX = Math.min(minX, origin.x + points[index] - offset);
    minY = Math.min(minY, origin.y + points[index + 1] - offset);
    maxX = Math.max(maxX, origin.x + points[index] - offset);
    maxY = Math.max(maxY, origin.y + points[index + 1] - offset);
  }
  return !Number.isFinite(minX) ? origin : {
    x: Math.floor(minX), y: Math.floor(minY), width: Math.ceil(maxX) - Math.floor(minX) + 1, height: Math.ceil(maxY) - Math.floor(minY) + 1
  };
};

const createPolygonSettings = async (
  cropCanvas: HTMLCanvasElement,
  alphaCrop: ProjectImageCrop,
  source: { format: string; height: number; width: number },
  { alphaThreshold, colorMargin, generatePolygons, maxPointCount, meshesEnabled, minimalDistance, slice9, transparentPadding }: Pick<ImageTransformOptions, 'alphaThreshold' | 'colorMargin' | 'generatePolygons' | 'maxPointCount' | 'meshesEnabled' | 'minimalDistance' | 'slice9' | 'transparentPadding'>
) => {
  const settings: ProjectImagePolygonSettingsInput = { alphaThreshold, colorMargin, crop: alphaCrop, maxPointCount, meshesEnabled, minimalDistance, polygonsApplied: generatePolygons, slice9, source, transparentPadding };
  if (!generatePolygons) return createQuadPolygonSettings(settings, source);

  const polygonBitmap = await createImageBitmap(cropCanvas);
  const polygonizer = new ImagePolygonizer();
  try {
    await polygonizer.init();
    const polygonConfig: ImageConfig = {
      config: { alphaThreshold: Math.max(1, alphaThreshold), maxPointCount: Math.min(maxPointCount, 32), minimalDistance },
      hasPolygons: false,
      id: 'preview',
      label: 'preview',
      outdated: false,
      polygonInfo: new Uint16Array(0),
      selected: false,
      src: polygonBitmap,
      type: source.format
    };
    const [result] = await polygonizer.polygonize([polygonConfig]);
    const polygonInfo = result?.data;
    if (!polygonInfo) return createQuadPolygonSettings(settings, source);

    const polygonData = PolygonData.getInstance();
    const polygons = polygonData.deserializePolygons(polygonInfo);
    const triangleIndices = polygonData.deserializeTriangles(polygonInfo);
    settings.offset = polygonData.deserializeOffset(polygonInfo);
    const shiftedPolygons = polygons.map((points) => points.map((point, index) => point + (index % 2 ? alphaCrop.y : alphaCrop.x)));
    settings.crop = getPolygonCrop(polygons, settings.offset, alphaCrop);
    settings.polygons = shiftedPolygons.flatMap((points, polygonIndex) => {
      const indices = triangleIndices[polygonIndex];
      if (!points?.length || !indices?.length) return [];
      const triangles = Uint8Array.from(indices);
      return [{ meshPoints: new Uint16Array(0), meshTriangles: new Uint8Array(0), points: new Uint16Array(points), triangles }];
    });
    return settings.polygons.length ? settings : createQuadPolygonSettings(settings, source);
  } finally {
    polygonBitmap.close();
    polygonizer.cancel();
  }
};

type ImageTransformOptions = {
  alphaThreshold: number;
  colorMargin: boolean;
  format: string;
  generatePolygons: boolean;
  maxPointCount: number;
  meshesEnabled: boolean;
  minimalDistance: number;
  slice9?: ProjectImageSlice9;
  transparentPadding: boolean;
};

export const createImageUpdate = async (source: ArrayBuffer, options: ImageTransformOptions) => {
  const sourceBitmap = await createImageBitmap(new Blob([source], { type: `image/${options.format}` }));
  try {
    const { crop, cropCanvas } = createCropCanvas(sourceBitmap, options.alphaThreshold);
    return createPolygonSettings(cropCanvas, crop, { format: options.format, height: sourceBitmap.height, width: sourceBitmap.width }, options);
  } finally {
    sourceBitmap.close();
  }
};
