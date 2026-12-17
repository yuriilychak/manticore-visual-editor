import { batch } from '@legendapp/state'

import { addGroup, getGroupsText, normalizeGroups, updateGroupText as replaceGroupText, type GlyphGroup } from '../glyphGroups'
import { projectStore$, setGlyphGroups } from '../projectStore'
import { setFontSizeRange } from '../stores/styleStore'
import { setText } from './glyphActions'
import { packStyle } from './packingActions'

function commit(groups: GlyphGroup[]): void {
  batch(() => {
    setGlyphGroups(groups)
    setText(getGroupsText(groups))
  })
}

export function addGlyphGroup(name: string): void {
  commit(addGroup(projectStore$.glyphGroups.get(), name))
}

export function removeGlyphGroup(name: string): void {
  if (name === 'Latin') return
  commit(projectStore$.glyphGroups.get().filter((group) => group.name !== name))
}

export function setGlyphGroupText(name: string, text: string): void {
  commit(replaceGroupText(projectStore$.glyphGroups.get(), name, text))
}

export function updateGlyphGroup(name: string, changes: Partial<Pick<GlyphGroup, 'fontSourceIndex' | 'size' | 'lineHeight' | 'sharp' | 'useOwnAtlas'>>): void {
  if (name === 'Latin' && changes.useOwnAtlas !== undefined) changes = { ...changes, useOwnAtlas: false }
  if (changes.size !== undefined) changes = { ...changes, size: Math.max(1, Math.min(255, Math.round(changes.size))) }
  const groups = projectStore$.glyphGroups.get().map((group) => group.name === name ? { ...group, ...changes } : group)
  setGlyphGroups(normalizeGroups(groups))
  void packStyle()
}

export function setGlyphFontSizeRange(range: [number, number]): void {
  setFontSizeRange(range)
}

export function restoreGlyphGroups(groups: GlyphGroup[]): void {
  setGlyphGroups(normalizeGroups(groups))
}
