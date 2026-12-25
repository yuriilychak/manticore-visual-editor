import { batch, observable } from '@legendapp/state'
import { useSelector } from '@legendapp/state/react'
import type { FillData, ShadowData, StrokeData } from '@snowb/font-engine/style'

import { commitDraftPatternImage, createFillSetters, resetDraftPatternImages } from './styleSetterFactory'
import { styleStore$ } from './styleStore'

type EffectDraft = {
  fill: FillData
  stroke: StrokeData
  shadow: ShadowData
  innerShadow: ShadowData
  useStroke: boolean
  useShadow: boolean
  useInnerShadow: boolean
  dirty: Record<'fill' | 'stroke' | 'shadow' | 'innerShadow', boolean>
}

function cloneFill<T extends FillData>(fill: T): T {
  return {
    ...fill,
    gradient: { ...fill.gradient, palette: fill.gradient.palette.map((item) => ({ ...item })) },
    patternTexture: { ...fill.patternTexture, buffer: fill.patternTexture.buffer.slice(0) },
  }
}

function snapshot(): EffectDraft {
  const style = styleStore$.style.get()
  return {
    fill: cloneFill(style.fill),
    stroke: cloneFill(style.stroke),
    shadow: { ...style.shadow },
    innerShadow: { ...style.innerShadow },
    useStroke: style.useStroke,
    useShadow: style.useShadow,
    useInnerShadow: style.useInnerShadow,
    dirty: { fill: false, stroke: false, shadow: false, innerShadow: false },
  }
}

export const effectDraft$ = observable<EffectDraft>(snapshot())

export function resetEffectDraft(): void {
  resetDraftPatternImages()
  effectDraft$.set(snapshot())
}

export function useEffectDraft<K extends keyof EffectDraft>(key: K): EffectDraft[K] {
  return useSelector(() => effectDraft$[key].get()) as EffectDraft[K]
}

export function useEffectDirty(key: keyof EffectDraft['dirty']): boolean {
  return useSelector(() => effectDraft$.dirty[key].get())
}

const draftFillSetters = createFillSetters(effectDraft$.fill, 'draftFill', () => effectDraft$.dirty.fill.set(true))
const draftStrokeSetters = createFillSetters(effectDraft$.stroke, 'draftStroke', () => effectDraft$.dirty.stroke.set(true))

function wrapSetters<T extends object>(setters: T, key: 'fill' | 'stroke'): T {
  return Object.fromEntries(Object.entries(setters).map(([name, setter]: [string, (...args: unknown[]) => void]) => [name, (...args: unknown[]) => {
    setter(...args)
    effectDraft$.dirty[key].set(true)
  }])) as T
}

export const fillDraftActions = wrapSetters(draftFillSetters, 'fill')
export const strokeFillDraftActions = wrapSetters(draftStrokeSetters, 'stroke')

export function setEffectDraft<K extends 'stroke' | 'shadow' | 'innerShadow'>(key: K, patch: Partial<EffectDraft[K]>): void {
  effectDraft$[key].assign(patch)
  effectDraft$.dirty[key].set(true)
}

export function setEffectEnabled(key: 'stroke' | 'shadow' | 'innerShadow', enabled: boolean): void {
  const field = key === 'stroke' ? 'useStroke' : key === 'shadow' ? 'useShadow' : 'useInnerShadow'
  effectDraft$[field].set(enabled)
  effectDraft$.dirty[key].set(true)
}

export function applyEffectDraft(key: keyof EffectDraft['dirty']): void {
  if (!effectDraft$.dirty[key].get()) return
  batch(() => {
    if (key === 'fill') {
      const fill = effectDraft$.fill.get()
      if (fill.patternTexture.src !== styleStore$.style.fill.patternTexture.src.get()) commitDraftPatternImage('fill')
      styleStore$.style.fill.set(cloneFill(fill))
    } else if (key === 'stroke') {
      const stroke = effectDraft$.stroke.get()
      if (stroke.patternTexture.src !== styleStore$.style.stroke.patternTexture.src.get()) commitDraftPatternImage('stroke')
      styleStore$.style.stroke.set(cloneFill(stroke))
      styleStore$.style.useStroke.set(effectDraft$.useStroke.get())
    } else if (key === 'shadow') {
      styleStore$.style.shadow.set({ ...effectDraft$.shadow.get() })
      styleStore$.style.useShadow.set(effectDraft$.useShadow.get())
    } else {
      styleStore$.style.innerShadow.set({ ...effectDraft$.innerShadow.get() })
      styleStore$.style.useInnerShadow.set(effectDraft$.useInnerShadow.get())
    }
    effectDraft$.dirty[key].set(false)
  })
}
