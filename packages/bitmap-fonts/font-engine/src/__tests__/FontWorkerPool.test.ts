import assert from 'node:assert/strict';
import test from 'node:test';

import { FontWorkerPool } from '../FontWorkerPool';
import type { FontJob } from '../types';
import { workerBudget } from '../utils';

class TestWorker {
  readonly messages: FontJob[] = [];
  terminations = 0;
  onmessage?: (event: MessageEvent) => void;

  postMessage(message: FontJob) {
    this.messages.push(message);
  }

  terminate() {
    this.terminations++;
  }
}

function fixture(count = 2) {
  const workers: TestWorker[] = [];
  const module = {} as WebAssembly.Module;
  const pool = new FontWorkerPool(
    count,
    () => {
      const worker = new TestWorker();
      workers.push(worker);
      return worker as unknown as Worker;
    },
    () => Promise.resolve(module)
  );
  function reply(index: number, data: unknown = {}) {
    const worker = workers[index];
    worker.onmessage!(new MessageEvent('message', { data }));
  }
  return { pool, workers, module, reply };
}

test('initializes once per worker, retains preview affinity and preserves results across out-of-order completion', async () => {
  const { pool, workers, module, reply } = fixture();
  const pages = Promise.all([pool.run('baked', []), pool.run('baked', [])]);
  assert.equal(workers[0].messages.length, 0);
  await Promise.resolve();
  for (const worker of workers) assert.deepEqual(worker.messages.at(-1), { kind: 'init', input: module });
  reply(0);
  reply(1);
  reply(1, { result: 'second' });
  const source = pool.run('previewSource', { directory: new Uint8Array(), pages: [] });
  assert.equal(workers[1].messages.length, 2);
  reply(0, { result: 'first' });
  assert.deepEqual(await pages, ['first', 'second']);
  assert.equal(workers[0].messages.length, 3);
  reply(0);
  await source;
  pool.close();
  pool.close();
  for (const worker of workers) assert.equal(worker.terminations, 1);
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
  await assert.rejects(running, { name: 'AbortError' });
  await assert.rejects(queued, { name: 'AbortError' });
  assert.equal(workers[0].messages.length, 2);
  reply(0, { result: 'stale' });
  assert.deepEqual(workers[0].messages.at(-1), { kind: 'composite', input: [] });
  reply(0, { error: 'atlas full' });
  await assert.rejects(current, /atlas full/);
  const next = pool.run('baked', []);
  reply(0, { result: null });
  assert.equal(await next, null);
  assert.equal(workers[0].terminations, 0);
  pool.close();
});

test('startup failure and modal close reject all outstanding work', async () => {
  const { pool, workers, reply } = fixture();
  const pending = pool.run('baked', []);
  await Promise.resolve();
  reply(0, { error: 'invalid WASM' });
  await assert.rejects(pending, /invalid WASM/);
  await assert.rejects(pool.run('baked', []), /invalid WASM/);
  for (const worker of workers) assert.equal(worker.terminations, 1);
  const early = fixture(1);
  const task = early.pool.run('baked', []);
  early.pool.close();
  await assert.rejects(task, { name: 'AbortError' });
  assert.equal(early.workers[0].messages.length, 0);
});

test('registers each source buffer once on every slot before measurements', async () => {
  const { pool, workers, reply } = fixture();
  const bytes = new ArrayBuffer(8);
  const first = pool.register(bytes, 'Test');
  assert.equal(pool.register(bytes, 'Test'), first);
  assert.equal(workers.length, 0);
  const work = Promise.all([pool.run('measure', {} as never), pool.run('measure', {} as never)]);
  await Promise.resolve();
  for (const [i, worker] of workers.entries()) {
    reply(i);
    assert.deepEqual(worker.messages.at(-1), { kind: 'register', input: { bytes, family: 'Test', id: 0 } });
    reply(i);
  }
  reply(0);
  reply(1);
  await work;
  assert.equal(await first, 0);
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
    assert.equal(workers[0].messages.at(-1)?.kind, kind);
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
  assert.deepEqual(workers[1].messages.at(-1), { kind: 'composite', input: [] });
  reply(1, { result: 3 });
  reply(0, { result: 1 });
  assert.deepEqual(await pending, [1, 2, 3]);
  pool.close();
});

for (const [cores, expected] of [
  [undefined, 1],
  [1, 1],
  [2, 1],
  [4, 3],
  [8, 7],
  [16, 15]
] as const) {
  test('bounds lazy work on ' + cores + ' logical processors', async () => {
    const { pool, workers, reply } = fixture(workerBudget(cores));
    assert.equal(workers.length, 0);
    const work = Promise.all(Array.from({ length: expected + 1 }, () => pool.run('baked', [])));
    assert.equal(workers.length, expected);
    await Promise.resolve();
    workers.forEach((_, i) => reply(i));
    workers.forEach((_, i) => reply(i));
    reply(0);
    await work;
    const next = pool.run('baked', []);
    assert.equal(workers.length, expected);
    pool.close();
    await assert.rejects(next, { name: 'AbortError' });
  });
}

test('create validates capacity and starts no workers before the first job', () => {
  assert.throws(() => FontWorkerPool.create(0), RangeError);
  const pool = FontWorkerPool.create(1);
  pool.close();
});
