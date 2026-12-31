import { AtlasSurface, type SurfaceRequest } from './atlas-surface';

let surface: AtlasSurface;

self.onmessage = async ({ data }: MessageEvent<SurfaceRequest>) => {
  try {
    if (data.type === 'start') {
      surface = await AtlasSurface.create(data.width, data.height);
    } else if (data.type === 'draw') {
      await surface.draw(data.images);
    } else {
      const result = surface.finish();
      self.postMessage(result, { transfer: [result.data.buffer] });
      return;
    }
    self.postMessage(null);
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  } finally {
    if (data.type === 'draw') data.images.forEach(({ frame }) => frame.close());
  }
};
