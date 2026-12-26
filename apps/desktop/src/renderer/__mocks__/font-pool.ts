import { FontJobs } from '@snowb/font-engine/fontJobs';
import type { JobInput, JobKind } from '@snowb/font-engine/types';

export class FontWorkerPool {
  static create() {
    const jobs = new FontJobs();
    let nextId = 0;
    return {
      close() {
        jobs.dispose();
      },
      async run<K extends JobKind>(kind: K, input: JobInput<K>) {
        return jobs.run(kind, input);
      },
      async register(bytes: ArrayBuffer, family: string) {
        const id = nextId++;
        await jobs.register({ bytes, family, id });
        return id;
      }
    };
  }
}
