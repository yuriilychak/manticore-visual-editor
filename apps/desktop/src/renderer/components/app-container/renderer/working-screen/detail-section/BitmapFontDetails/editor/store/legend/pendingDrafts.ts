import { batch } from '@legendapp/state'

import { applyPackingBatch } from './actions/packingActions'
import { applyEffectDraft } from './stores/effectDraftStore'
import { applyFontDraft } from './stores/fontDraftStore'

const pending = new Map<string, () => void>()

export function registerPendingDraft(key: string, apply: () => void): () => void {
  pending.set(key, apply)
  return () => { if (pending.get(key) === apply) pending.delete(key) }
}

export function applyAllDrafts(): void {
  applyPackingBatch(() => batch(() => {
    applyFontDraft()
    for (const effect of ['fill', 'stroke', 'shadow', 'innerShadow'] as const) applyEffectDraft(effect)
    for (const apply of [...pending.values()]) apply()
  }))
}
