import { batch } from '@legendapp/state'

import { createGlyphGroup, getGroupsText, hasCharsetCapacity, type GlyphGroup,normalizeGroups, updateGroupText as replaceGroupText } from '../glyphGroups'
import { MAX_FONT_SIZE, MIN_FONT_SIZE } from '../fontSizeLimits'
import { projectStore$, setGlyphGroups } from '../projectStore'
import { setFontSizeRange } from '../stores/styleStore'

import { setText } from './glyphActions'
import { packStyle } from './packingActions'

function commit(groups: GlyphGroup[], changedGroupName?: string): void {
  batch(() => {
    setGlyphGroups(groups)
    setText(getGroupsText(groups), changedGroupName)
  })
}

export function addGlyphGroup(name: string): void {
  const groups = projectStore$.glyphGroups.get()
  const trimmed = name.trim()
  if (!trimmed || (trimmed !== 'Latin' && !hasCharsetCapacity(groups)) ||
      groups.some((group) => group.name.toLowerCase() === trimmed.toLowerCase())) return
  setGlyphGroups([...groups, { ...createGlyphGroup(trimmed, ''), pendingApply: true }])
}

export function removeGlyphGroup(name: string): void {
  if (name === 'Latin') return
  const groups = projectStore$.glyphGroups.get()
  if (groups.find((group) => group.name === name)?.pendingApply) {
    setGlyphGroups(groups.filter((group) => group.name !== name))
  } else {
    commit(groups.filter((group) => group.name !== name))
  }
}

export function applyGlyphGroup(name: string, draft: GlyphGroup): GlyphGroup | undefined {
  const groups = projectStore$.glyphGroups.get()
  const current = groups.find((group) => group.name === name)
  if (!current || !Number.isFinite(draft.size) || draft.size < MIN_FONT_SIZE || draft.size > MAX_FONT_SIZE ||
      !Number.isFinite(draft.lineHeight) || draft.lineHeight <= 0 || !Number.isFinite(draft.sharp)) return undefined
  const withText = replaceGroupText(groups, name, draft.text)
  const next = normalizeGroups(withText.map((group) => group.name === name
    ? {
        ...group,
        fontSourceIndex: draft.fontSourceIndex,
        size: draft.size,
        lineHeight: draft.lineHeight,
        sharp: draft.sharp,
        useOwnAtlas: name === 'Latin' ? false : draft.useOwnAtlas,
        pendingApply: false,
      }
    : group))
  setGlyphGroups(next)
  const changedGroupName = current.useOwnAtlas === (name === 'Latin' ? false : draft.useOwnAtlas) ? name : undefined
  if (getGroupsText(next) !== getGroupsText(groups)) setText(getGroupsText(next), changedGroupName)
  else void packStyle(changedGroupName)
  return next.find((group) => group.name === name)
}

export function setGlyphGroupText(name: string, text: string): void {
  commit(replaceGroupText(projectStore$.glyphGroups.get(), name, text), name)
}

export function updateGlyphGroup(name: string, changes: Partial<Pick<GlyphGroup, 'fontSourceIndex' | 'size' | 'lineHeight' | 'sharp' | 'useOwnAtlas'>>): void {
  if (name === 'Latin' && changes.useOwnAtlas !== undefined) changes = { ...changes, useOwnAtlas: false }
  if (changes.size !== undefined) changes = { ...changes, size: Math.max(MIN_FONT_SIZE, Math.min(MAX_FONT_SIZE, Math.round(changes.size))) }
  const previous = projectStore$.glyphGroups.get().find((group) => group.name === name)
  const groups = projectStore$.glyphGroups.get().map((group) => group.name === name ? { ...group, ...changes } : group)
  setGlyphGroups(normalizeGroups(groups))
  void packStyle(previous?.useOwnAtlas === changes.useOwnAtlas || changes.useOwnAtlas === undefined ? name : undefined)
}

export function setGlyphFontSizeRange(range: [number, number]): void {
  setFontSizeRange(range)
}

export function restoreGlyphGroups(groups: GlyphGroup[]): void {
  setGlyphGroups(normalizeGroups(groups))
}
