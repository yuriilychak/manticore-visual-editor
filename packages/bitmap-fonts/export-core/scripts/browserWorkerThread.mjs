import { parentPort, workerData } from 'node:worker_threads';

if (!parentPort) throw new Error('A parent thread is required');
const queued = [];
const context = {
  postMessage: (data, transfer) => parentPort.postMessage(data, transfer)
};
Object.assign(globalThis, { self: context });
parentPort.on('message', (data) => {
  if (context.onmessage) context.onmessage({ data });
  else queued.push(data);
});
await import(workerData.moduleUrl);
for (const data of queued) context.onmessage?.({ data });
