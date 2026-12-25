import { expect, jest, test } from '@jest/globals';

import { FontWorkerPool, workerBudget } from '../../FontWorkerPool';

function fixture(count = 2) {
  const workers: Worker[] = [];
  const module = {} as WebAssembly.Module;
  const pool = new FontWorkerPool(
    count,
    () => {
      const worker = { postMessage: jest.fn(), terminate: jest.fn() } as unknown as Worker;
      workers.push(worker);
      return worker;
    },
    () => Promise.resolve(module)
  );
  function reply(index: number, data: unknown = {}) {
    const worker = workers[index];
    worker.onmessage!.call(worker, new MessageEvent('message', { data }));
  }
  return { pool, workers, module, reply };
}

test('initializes once per worker, retains preview affinity and preserves results across out-of-order completion', async () => {
  const { pool, workers, module, reply } = fixture();
  const pages = Promise.all([pool.run('baked', []), pool.run('baked', [])]);
  expect(workers[0].postMessage).not.toHaveBeenCalled();
  await Promise.resolve();
  for (const worker of workers) expect(worker.postMessage).toHaveBeenCalledWith({ kind: 'init', input: module });
  reply(0);
  reply(1);
  reply(1, { result: 'second' });
  const source = pool.run('previewSource', { directory: new Uint8Array(), pages: [] });
  expect(workers[1].postMessage).toHaveBeenCalledTimes(2);
  reply(0, { result: 'first' });
  await expect(pages).resolves.toEqual(['first', 'second']);
  expect(workers[0].postMessage).toHaveBeenCalledTimes(3);
  reply(0);
  await source;
  pool.close();
  pool.close();
  for (const worker of workers) expect(worker.terminate).toHaveBeenCalledTimes(1);
});

test('cancelled running work drains before the next task and a failed task leaves its slot usable', async () => {
  const { pool, workers, reply } = fixture(1);
  const controller = new AbortController();
  const running = pool.run('baked', [], controller.signal);
  await Promise.resolve();
  reply(0);
  const queued = pool.run('baked', [], controller.signal);
  const current = pool.run('composite', []);
  controller.abort();
  await expect(running).rejects.toMatchObject({ name: 'AbortError' });
  await expect(queued).rejects.toMatchObject({ name: 'AbortError' });
  expect(workers[0].postMessage).toHaveBeenCalledTimes(2);
  reply(0, { result: 'stale' });
  expect(workers[0].postMessage).toHaveBeenLastCalledWith({ kind: 'composite', input: [] });
  reply(0, { error: 'atlas full' });
  await expect(current).rejects.toThrow('atlas full');
  const next = pool.run('baked', []);
  reply(0, { result: null });
  await expect(next).resolves.toBeNull();
  expect(workers[0].terminate).not.toHaveBeenCalled();
  pool.close();
});

test('startup failure and modal close reject all outstanding work', async () => {
  const { pool, workers, reply } = fixture();
  const pending = pool.run('baked', []);
  await Promise.resolve();
  reply(0, { error: 'invalid WASM' });
  await expect(pending).rejects.toThrow('invalid WASM');
  await expect(pool.run('baked', [])).rejects.toThrow('invalid WASM');
  for (const worker of workers) expect(worker.terminate).toHaveBeenCalledTimes(1);
  const early = fixture(1);
  const task = early.pool.run('baked', []);
  early.pool.close();
  await expect(task).rejects.toMatchObject({ name: 'AbortError' });
  expect(early.workers[0].postMessage).not.toHaveBeenCalled();
});

test('registers each source buffer once on every slot before measurements', async () => {
  const { pool, workers, reply } = fixture();
  const bytes = new ArrayBuffer(8);
  const first = pool.register(bytes, 'Test');
  expect(pool.register(bytes, 'Test')).toBe(first);
  expect(workers).toHaveLength(0);
  const work = Promise.all([pool.run('measure', {} as never), pool.run('measure', {} as never)]);
  await Promise.resolve();
  for (const [i, worker] of workers.entries()) {
    reply(i);
    expect(worker.postMessage).toHaveBeenLastCalledWith({ kind: 'register', input: { bytes, family: 'Test', id: 0 } });
    reply(i);
  }
  reply(0);
  reply(1);
  await work;
  await expect(first).resolves.toBe(0);
  pool.close();
});

test('interactive requests pass queued pages and keep their source order', async () => {
  const { pool, workers, reply } = fixture(1);
  const input = { directory: new Uint8Array(), pages: [] };
  const pending = Promise.all([
    pool.run('baked', []),
    pool.run('composite', []),
    pool.run('previewSource', input),
    pool.run('preview', {} as never)
  ]);
  await Promise.resolve();
  reply(0);
  for (const kind of ['previewSource', 'preview', 'baked', 'composite']) {
    expect(workers[0].postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ kind }));
    reply(0);
  }
  await pending;
  pool.close();
});

test('an idle slot takes a queued page from a busy slot', async () => {
  const { pool, workers, reply } = fixture();
  const pending = Promise.all([pool.run('baked', []), pool.run('baked', []), pool.run('composite', [])]);
  await Promise.resolve();
  reply(0);
  reply(1);
  reply(1, { result: 2 });
  expect(workers[1].postMessage).toHaveBeenLastCalledWith({ kind: 'composite', input: [] });
  reply(1, { result: 3 });
  reply(0, { result: 1 });
  await expect(pending).resolves.toEqual([1, 2, 3]);
  pool.close();
});

test.each([
  [undefined, 1],
  [1, 1],
  [2, 1],
  [4, 3],
  [8, 7],
  [16, 15]
] as const)('bounds lazy work on %s logical processors', async (cores, expected) => {
  const { pool, workers, reply } = fixture(workerBudget(cores));
  expect(workers).toHaveLength(0);
  const work = Promise.all(Array.from({ length: expected + 1 }, () => pool.run('baked', [])));
  expect(workers).toHaveLength(expected);
  await Promise.resolve();
  workers.forEach((_, i) => reply(i));
  workers.forEach((_, i) => reply(i));
  reply(0);
  await work;
  const next = pool.run('baked', []);
  expect(workers).toHaveLength(expected);
  pool.close();
  await expect(next).rejects.toMatchObject({ name: 'AbortError' });
});
