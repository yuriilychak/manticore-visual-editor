import { batch } from '@legendapp/state';

import { applyPackingBatch } from './actions/packing-actions';

const pending = new Map<string, () => void>();

export function registerPendingDraft(key: string, apply: () => void): () => void {
  pending.set(key, apply);
  return () => {
    if (pending.get(key) === apply) pending.delete(key);
  };
}

export function applyAllDrafts(applySections: () => void): void {
  applyPackingBatch(() =>
    batch(() => {
      applySections();
      for (const apply of [...pending.values()]) apply();
    })
  );
}
