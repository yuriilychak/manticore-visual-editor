import { handlers } from '@snowb/font-engine/fontJobs';
import type { JobKind } from '@snowb/font-engine/types';

export function createPool() {
  let nextId = 0;
  return {
    close() {},
    async run(kind: JobKind, input: never) {
      return handlers[kind](input);
    },
    async register(bytes: ArrayBuffer, family: string) {
      const id = nextId++;
      await handlers.register({ bytes, family, id });
      return id;
    }
  };
}
