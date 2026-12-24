import { handlers, type JobInput, type JobKind } from 'src/workers/fontJobs';

// jsdom has no module workers. Exercise the same handlers in this test realm.
export const fontWorkerCount = 2;
export function mountFontPool() {}
export async function runFontJob<K extends JobKind>(kind: K, input: JobInput<K>) {
  return handlers[kind](input as never);
}

let nextId = 0;
export async function registerFont(bytes: ArrayBuffer, family: string) {
  const id = nextId++;
  await handlers.register({ bytes, family, id });
  return id;
}
