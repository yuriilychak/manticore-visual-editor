import { batch } from '@legendapp/state'

import { MAX_FONT_SIZE, MIN_FONT_SIZE } from '../font-size-limits'
import { createGlyphGroup, getGroupsText, type GlyphGroup, hasCharsetCapacity, normalizeGroups, updateGroupText as replaceGroupText } from '../glyph-groups'
import { projectStore$, setGlyphGroups } from '../project-store'

import { setText } from './glyph-actions'
import { packStyle } from './packing-actions'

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
