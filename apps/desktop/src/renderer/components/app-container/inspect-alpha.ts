import { type AlphaRequest, inspectBitmap } from './image-alpha';

type AlphaResult = ReturnType<typeof inspectBitmap>;
let worker: Worker | undefined;
let queue = Promise.resolve();
let pending = 0;

const inspect = async (request: AlphaRequest, transfer: boolean) => {
  if (typeof Worker === 'undefined') return inspectBitmap(request);
  const { default: AlphaWorker } = await import('./image-alpha-worker?worker');
  // Import can transfer ownership. Polygon editing still needs the original bitmap.
  const bitmap = transfer ? request.bitmap : await createImageBitmap(request.bitmap);
  const current = (worker ??= new AlphaWorker());
  return new Promise<AlphaResult>((resolve, reject) => {
    current.onmessage = ({ data }) => resolve(data);
    current.onmessageerror = () => reject(new Error('Could not read alpha worker response.'));
    current.onerror = (event) => {
      current.terminate();
      worker = undefined;
      reject(new Error(event.message));
    };
    try {
      current.postMessage({ ...request, bitmap }, [bitmap]);
    } catch (error) {
      bitmap.close();
      reject(error);
    }
  });
};

export const inspectAlpha = (request: AlphaRequest, transfer = false) => {
  pending++;
  const result = queue.then(() => inspect(request, transfer));
  queue = result.then(
    () => undefined,
    () => undefined
  );
  return result.finally(() => {
    if (--pending === 0) {
      worker?.terminate();
      worker = undefined;
    }
  });
};
