import type { ProjectImagePolygonSettings } from '@manticore/project/image-polygon-settings';
import type { AtlasSprite } from 'atlas-output-pipeline';
import type { AtlasLayout } from 'atlas-packer';

import rasterizerUrl from '../../../../../../../../../../wasm/atlas-rasterizer-algo.wasm?url';

type Placement = AtlasLayout['items'][number];
type PolygonBounds = { height: number; maxX: number; maxY: number; minX: number; minY: number; width: number };

export type AtlasDraw = {
  frame: VideoFrame;
  premultiplied?: boolean;
  placements: readonly Placement[];
  settings: ProjectImagePolygonSettings;
};

export type SurfaceRequest =
  { type: 'start'; width: number; height: number } | { type: 'draw'; images: AtlasDraw[] } | { type: 'finish' };

export type SurfaceResult = { data: Uint8ClampedArray; sprites: AtlasSprite[] };

const getPolygonBounds = (
  points: Uint16Array | undefined,
  crop: { height: number; width: number; x: number; y: number },
  offset = 0
): PolygonBounds => {
  if (!points?.length)
    return { height: crop.height, maxX: crop.width, maxY: crop.height, minX: 0, minY: 0, width: crop.width };
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (let index = 0; index < points.length; index += 2) {
    const x = points[index] - crop.x - offset,
      y = points[index + 1] - crop.y - offset;
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  return { height: maxY - minY, maxX, maxY, minX, minY, width: maxX - minX };
};

type Rasterizer = {
  memory: WebAssembly.Memory;
  start(side: number): number;
  prepare(width: number, height: number, pointCount: number): number;
  source(): number;
  unpack(left: number, top: number, width: number, height: number, flags: number): number;
  points(): number;
  draw(x: number, y: number, rotation: number): number;
  pixels(): number;
};

async function loadRasterizer(): Promise<Rasterizer> {
  let bytes: ArrayBuffer;
  if (rasterizerUrl.startsWith('data:')) {
    // The packaged worker cannot fetch file: URLs.
    const binary = atob(rasterizerUrl.slice(rasterizerUrl.indexOf(',') + 1));
    bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0)).buffer;
  } else {
    // Vite can cache inline assets outside its watched renderer root across
    // Rust rebuilds. Read the current binary when a new generation starts.
    const response = await fetch(rasterizerUrl, { cache: 'no-store' });
    if (!response.ok) throw new Error(`Could not load atlas rasterizer (HTTP ${response.status}).`);
    bytes = await response.arrayBuffer();
  }
  const { instance } = await WebAssembly.instantiate(bytes);
  const wasm = instance.exports;
  for (const name of ['start', 'prepare', 'source', 'unpack', 'points', 'draw', 'pixels']) {
    if (typeof wasm[name] !== 'function')
      throw new Error(`Incompatible atlas rasterizer. Missing WASM export "${name}".`);
  }
  return wasm as unknown as Rasterizer;
}

export class AtlasSurface {
  readonly #wasm: Rasterizer;
  readonly #sprites: AtlasSprite[] = [];
  readonly #side: number;

  static async create(width: number, height: number) {
    return new AtlasSurface(width, height, await loadRasterizer());
  }

  private constructor(width: number, height: number, wasm: Rasterizer) {
    this.#wasm = wasm;
    if (width !== height || !Number.isInteger(width) || width < 32 || width > 4096 || !this.#wasm.start(width)) {
      throw new Error('Invalid atlas dimensions.');
    }
    this.#side = width;
  }

  async draw(images: AtlasDraw[]) {
    for (const { frame, premultiplied = false, placements, settings } of images) {
      for (const placement of placements) await this.#drawPiece(frame, settings, placement, premultiplied);
    }
  }

  async #drawPiece(
    frame: VideoFrame,
    settings: ProjectImagePolygonSettings,
    placement: Placement,
    premultiplied: boolean
  ) {
    const { crop, offset } = settings;
    const { x, y, polygonIndex } = placement;
    const rotation = placement.rotation ?? (placement.rotated ? 90 : 0);
    const points = polygonIndex == null ? undefined : settings.polygons[polygonIndex]?.points;
    const { width, height, minX, minY } = getPolygonBounds(points, crop, offset);
    const wasm = this.#wasm;
    if (
      (polygonIndex != null && (!points?.length || points.length % 2 !== 0)) ||
      width > this.#side ||
      height > this.#side ||
      width <= 0 ||
      height <= 0 ||
      ![width, height, x, y, rotation].every(Number.isSafeInteger) ||
      x < 0 ||
      y < 0 ||
      x >= this.#side ||
      y >= this.#side ||
      ![0, 90, 180, 270].includes(rotation) ||
      !wasm.prepare(width, height, (points?.length ?? 0) / 2)
    ) {
      throw new Error('Invalid atlas placement for image ' + placement.id);
    }

    // Clip to both the authored crop and the actual frame. Polygon vertices
    // and transparent padding may extend beyond either rectangle.
    const originX = crop.x + minX,
      originY = crop.y + minY;
    const left = Math.max(originX, crop.x, 0),
      top = Math.max(originY, crop.y, 0);
    const right = Math.min(originX + width, crop.x + crop.width, frame.codedWidth);
    const bottom = Math.min(originY + height, crop.y + crop.height, frame.codedHeight);
    if (left < right && top < bottom) {
      const rect = { x: left, y: top, width: right - left, height: bottom - top };
      // Native packed bytes retain straight RGB at very low alpha. Requesting
      // an RGBA conversion in Chromium can round through premultiplied RGB.
      const format = frame.format;
      const native =
        (format === 'BGRA' || format === 'RGBA' || format === 'BGRX' || format === 'RGBX') &&
        frame.colorSpace.primaries === 'bt709' &&
        frame.colorSpace.transfer === 'iec61966-2-1';
      // Rust unpack flags: swap B/R, replace X with opaque alpha, undo premultiplication.
      let flags = native ? Number(format.startsWith('B')) + 2 * Number(format.endsWith('X')) : 0;
      if (premultiplied) flags |= 4;
      const target = new Uint8Array(wasm.memory.buffer, wasm.source(), rect.width * rect.height * 4);
      await frame.copyTo(target, native ? { rect } : { rect, format: 'RGBA', colorSpace: 'srgb' });
      if (!wasm.unpack(left - originX, top - originY, rect.width, rect.height, flags)) {
        throw new Error('Invalid sprite crop for image ' + placement.id);
      }
    } else {
      new Uint8Array(wasm.memory.buffer, wasm.source(), width * height * 4).fill(0);
    }
    if (points) {
      const local = new Uint16Array(wasm.memory.buffer, wasm.points(), points.length);
      for (let i = 0; i < points.length; i += 2) {
        local[i] = points[i] - offset - crop.x - minX;
        local[i + 1] = points[i + 1] - offset - crop.y - minY;
      }
    }
    if (!wasm.draw(x, y, rotation)) throw new Error('Sprite exceeds atlas bounds for image ' + placement.id);
    this.#sprites.push({
      height: rotation % 180 === 0 ? height : width,
      scaleFix: settings.colorMargin,
      width: rotation % 180 === 0 ? width : height,
      x,
      y
    });
  }

  finish(): SurfaceResult {
    // A WASM memory buffer cannot be transferred to the renderer. Copy the completed page once.
    const data = new Uint8ClampedArray(this.#wasm.memory.buffer, this.#wasm.pixels(), this.#side ** 2 * 4);
    return { data: data.slice(), sprites: this.#sprites };
  }
}
