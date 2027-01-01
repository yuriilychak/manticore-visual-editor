export type AtlasImage = { height: number; id: number; width: number };
export type AtlasPolygonImage = AtlasImage & { polygons?: readonly Float32Array[] };
/** `localX`/`localY` locate a polygon in its source sprite; `x`/`y` locate it in the atlas. */
export type AtlasPlacement = {
  id: number;
  localX: number;
  localY: number;
  polygonIndex?: number;
  rotated: boolean;
  rotation?: number;
  x: number;
  y: number;
};
export type AtlasLayout = { height: number; items: AtlasPlacement[]; width: number };
export type AtlasPackingInput = { id: number; polygonIndex?: number; points: Float32Array; sourceId: number };
export type PolygonPackingOptions = {
  signal?: AbortSignal;
  packPolygons?: (side: number, polygons: number[][], progress: (iteration: number) => void) =>
    Promise<Array<{ id: number; rotation: number; x: number; y: number }> | null>;
  packQuad?: (images: readonly AtlasImage[]) => Promise<AtlasLayout | null>;
  onError?: (message: string) => void;
  onInput?: (inputs: readonly AtlasPackingInput[], size: number) => void;
  onProgress?: (completedIterations: number, totalIterations: number) => void;
};

/** Empty space around every sprite so adjacent polygons never touch. */
export const ATLAS_PADDING = 2;
export const MAX_ATLAS_SIZE = 4096;
export const MAX_POWER_OF_TWO_ATLAS_SIZE = 4096;
