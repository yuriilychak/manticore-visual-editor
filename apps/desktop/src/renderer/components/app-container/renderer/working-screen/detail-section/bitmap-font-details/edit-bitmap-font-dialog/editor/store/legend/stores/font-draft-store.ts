import { batch, observable } from '@legendapp/state'
import { useSelector } from '@legendapp/state/react'

import { setCompositFont, setFontSizeRange, setOutputFontSize, setOutputLineHeight, setVariationSettings, styleStore$ } from './style-store'
import { packStyle } from '../actions/packing-actions'

type FontDraft = {
  size: number
  lineHeight: number
  sizeRange: [number, number]
  composit: boolean
  variationSettings: Record<string, number>
  dirty: boolean
}

function snapshot(): FontDraft {
  return {
    ...styleStore$.outputFont.get(),
    sizeRange: [...styleStore$.outputFont.sizeRange.get()] as [number, number],
    variationSettings: { ...styleStore$.style.font.variationSettings.get() },
    dirty: false,
  }
}

const fontDraft$ = observable<FontDraft>(snapshot())

export function resetFontDraft(): void {
  fontDraft$.set(snapshot())
}

export function useFontDraft(): FontDraft {
  return useSelector(() => fontDraft$.get())
}

export function setFontDraft(patch: Partial<Omit<FontDraft, 'dirty'>>): void {
  batch(() => {
    fontDraft$.assign(patch)
    fontDraft$.dirty.set(true)
  })
}

export function applyFontDraft(): void {
  const draft = fontDraft$.get()
  if (!draft.dirty) return
  batch(() => {
    setOutputFontSize(draft.size)
    setFontSizeRange(draft.sizeRange)
    setOutputLineHeight(draft.lineHeight)
    setCompositFont(draft.composit)
    setVariationSettings({ ...draft.variationSettings })
    fontDraft$.dirty.set(false)
  })
  void packStyle()
}
