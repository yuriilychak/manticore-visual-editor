import { type AlphaRequest, inspectBitmap } from './image-alpha';

self.onmessage = ({ data }: MessageEvent<AlphaRequest>) => {
  try {
    self.postMessage(inspectBitmap(data));
  } finally {
    data.bitmap.close();
  }
};
