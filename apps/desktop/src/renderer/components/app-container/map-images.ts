// Bound simultaneous IPC requests, decodes and canvas allocations across a batch.
export const mapImages = async <T, R>(
  items: readonly T[],
  process: (item: T, index: number) => Promise<R>,
  concurrency = 4
): Promise<R[]> => {
  if (!Number.isInteger(concurrency) || concurrency < 1) throw new RangeError('Invalid image concurrency.');
  const results = new Array<R>(items.length);
  let next = 0;
  const run = async () => {
    while (next < items.length) {
      const index = next++;
      try {
        results[index] = await process(items[index], index);
      } catch (error) {
        next = items.length;
        throw error;
      }
    }
  };
  const workers = await Promise.allSettled(Array.from({ length: Math.min(concurrency, items.length) }, run));
  const failure = workers.find((result) => result.status === 'rejected');
  if (failure) throw failure.reason;
  return results;
};
