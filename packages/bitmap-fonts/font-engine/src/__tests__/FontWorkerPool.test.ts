import assert from 'node:assert/strict';
import test from 'node:test';

import { FontWorkerPool } from '../FontWorkerPool';
import type { FontJob, NativeFonts } from '../types';
import { workerBudget } from '../utils';

class TestWorker {
  readonly messages: FontJob[] = [];
  terminations = 0;
  onerror?: (event: ErrorEvent) => void;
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
  const pool = new FontWorkerPool(count, () => {
    const worker = new TestWorker();
    workers.push(worker);
    return worker as unknown as Worker;
  });
  function reply(index: number, data: unknown = {}) {
    const worker = workers[index];
    worker.onmessage!(new MessageEvent('message', { data }));
  }
  return { pool, workers, reply };
}

test('retains preview affinity and preserves results across out-of-order completion', async () => {
  const { pool, workers, reply } = fixture();
  const pages = Promise.all([pool.run('baked', []), pool.run('baked', [])]);
  reply(1, { result: 'second' });
  const source = pool.run('previewSource', { directory: new Uint8Array(), pages: [] });
  assert.equal(workers[1].messages.length, 1);
  reply(0, { result: 'first' });
  assert.deepEqual(await pages, ['first', 'second']);
  assert.equal(workers[0].messages.length, 2);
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
  const queued = pool.run('baked', [], controller.signal);
  const current = pool.run('composite', []);
  controller.abort();
  await assert.rejects(running, { name: 'AbortError' });
  await assert.rejects(queued, { name: 'AbortError' });
  assert.equal(workers[0].messages.length, 1);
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
  workers[0].onerror?.({ message: 'startup failed' } as ErrorEvent);
  await assert.rejects(pending, /startup failed/);
  await assert.rejects(pool.run('baked', []), /startup failed/);
  for (const worker of workers) assert.equal(worker.terminations, 1);
  const early = fixture(1);
  const task = early.pool.run('baked', []);
  early.pool.close();
  await assert.rejects(task, { name: 'AbortError' });
  assert.equal(early.workers[0].messages.length, 1);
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
  for (const kind of ['baked', 'previewSource', 'preview', 'composite']) {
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

test('native font slots start jobs without an initialization round trip', async () => {
  const worker = new TestWorker();
  const pool = new FontWorkerPool(1, () => worker as unknown as Worker, {} as NativeFonts);
  const task = pool.run('measure', { font: { fonts: [] } } as never);
  assert.deepEqual(worker.messages, [{ kind: 'measure', input: { font: { fonts: [] } }, native: true }]);
  worker.onmessage!(new MessageEvent('message', { data: { result: new Map() } }));
  await task;
  pool.close();
});

test('native text sends only missing letters to fallback and merges in source order', async () => {
  const worker = new TestWorker();
  const mask = new Uint8Array(9);
  const native = {
    async compose(operation: string) {
      assert.equal(operation, 'textBatch');
      return [mask, new Uint8Array(), new Uint8Array([0]), mask];
    }
  } as unknown as NativeFonts;
  const pool = new FontWorkerPool(1, () => worker as unknown as Worker, native);
  const task = pool.run('text', {
    font: { fonts: [{ id: 0 }], size: 24, sharp: 0 },
    letters: ['A', '★', ' ', 'A'],
    start: 0,
    end: 4,
    settings: {}
  } as never);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(worker.messages.length, 1);
  const message = worker.messages[0];
  assert.equal(message.kind, 'text');
  assert.deepEqual(message.input.letters, ['★']);
  worker.onmessage!(new MessageEvent('message', { data: { result: [{ letter: '★' }] } }));
  assert.deepEqual(
    (await task).map(({ letter }) => letter),
    ['A', '★', 'A']
  );
  pool.close();
});
