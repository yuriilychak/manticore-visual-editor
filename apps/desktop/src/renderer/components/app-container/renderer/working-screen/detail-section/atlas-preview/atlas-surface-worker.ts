import { AtlasSurface, type SurfaceRequest } from './atlas-surface';

let surface: AtlasSurface;
let width: number;
let height: number;

self.onmessage = ({ data }: MessageEvent<SurfaceRequest>) => {
  if (data.type === 'start') {
    width = data.width;
    height = data.height;
    surface = new AtlasSurface(width, height);
  } else if (data.type === 'draw') {
    try {
      surface.draw(data.images);
    } finally {
      data.images.forEach(({ bitmap }) => bitmap.close());
    }
  } else {
    const result = surface.finish(width, height);
    self.postMessage(result, { transfer: [result.data.buffer] });
    return;
  }
  self.postMessage(null);
};
