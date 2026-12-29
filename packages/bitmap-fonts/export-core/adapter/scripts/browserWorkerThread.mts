import { parentPort, type TransferListItem, workerData } from 'node:worker_threads';

const port = parentPort;
if (!port) throw new Error('A parent thread is required');
const queued: unknown[] = [];
const context: {
  onmessage?: (event: { data: unknown }) => void;
  postMessage(data: unknown, transfer?: readonly TransferListItem[]): void;
} = {
  postMessage: (data, transfer) => port.postMessage(data, transfer)
};
Object.assign(globalThis, { self: context });
port.on('message', (data) => {
  if (context.onmessage) context.onmessage({ data });
  else queued.push(data);
});
await import(workerData.moduleUrl);
for (const data of queued) context.onmessage?.({ data });
