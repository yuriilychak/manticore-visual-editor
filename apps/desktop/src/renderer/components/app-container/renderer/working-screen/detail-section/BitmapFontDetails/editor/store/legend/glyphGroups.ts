import { DEFAULT_FONT_SIZE, MAX_FONT_SIZE, MIN_FONT_SIZE } from './fontSizeLimits'

export interface GlyphGroup {
  pendingApply?: boolean
  name: string
  text: string
  fontSourceIndex: number | null
  size: number
  lineHeight: number
  sharp: number
  useOwnAtlas: boolean
}

export const MAX_ADDITIONAL_CHARSETS = 64

export const hasCharsetCapacity = (groups: GlyphGroup[]): boolean =>
  groups.filter((group) => group.name !== 'Latin').length < MAX_ADDITIONAL_CHARSETS

const characters = (start: number, end: number): string =>
  Array.from({ length: end - start + 1 }, (_, index) => String.fromCodePoint(start + index))
    .filter((character) => /[\p{L}\p{M}\p{N}\p{P}\p{S}]/u.test(character))
    .join('')

export const CHARSET_PRESETS: Readonly<Record<string, string>> = {
  Latin: ` ${characters(0x21, 0x7e)}`,
  'Latin Extended': characters(0x00c0, 0x024f),
  Cyrillic: characters(0x0400, 0x052f),
  Greek: characters(0x0370, 0x03ff),
  Hebrew: characters(0x0590, 0x05ff),
  Arabic: characters(0x0600, 0x06ff),
}

export const normalizeGroupText = (text: string): string =>
  Array.from(new Set(Array.from(text.replace(/[^\S ]/gm, '')))).join('')

export const createGlyphGroup = (name: string, text = CHARSET_PRESETS[name] ?? ''): GlyphGroup => ({
  name: name.trim(),
  text: normalizeGroupText(text),
  fontSourceIndex: null,
  size: DEFAULT_FONT_SIZE,
  lineHeight: 1.25,
  sharp: 80,
  useOwnAtlas: false,
})

export const getGroupsText = (groups: GlyphGroup[]): string =>
  normalizeGroupText(groups.map((group) => group.text).join(''))

export function includeCharactersInLatin(groups: GlyphGroup[], characters: readonly string[]): GlyphGroup[] {
  const existing = new Set(Array.from(getGroupsText(groups)))
  const missing = characters.filter((character) => character && !existing.has(character))
  if (!missing.length) return groups
  return groups.map((group) => group.name === 'Latin'
    ? { ...group, text: normalizeGroupText(group.text + missing.join('')) }
    : group)
}

export const getOwnAtlasGroups = (groups: GlyphGroup[]): GlyphGroup[] =>
  groups.filter((group) => group.name !== 'Latin' && group.useOwnAtlas)

export const getAtlasNames = (groups: GlyphGroup[]): string[] =>
  ['Latin', ...getOwnAtlasGroups(groups).map((group) => group.name)]

export function getAtlasPageByLetter(groups: GlyphGroup[]): Map<string, number> {
  const pages = new Map<string, number>()
  getOwnAtlasGroups(groups).forEach((group, index) => {
    for (const letter of group.text) pages.set(letter, index + 1)
  })
  return pages
}

export function normalizeGroups(groups: GlyphGroup[]): GlyphGroup[] {
  const owned = new Set<string>()
  const names = new Set<string>()
  return groups.flatMap((group) => {
    const name = group.name.trim()
    if (!name || names.has(name.toLowerCase())) return []
    names.add(name.toLowerCase())
    const text = Array.from(normalizeGroupText(group.text))
      .filter((character) => !owned.has(character))
      .join('')
    for (const character of text) owned.add(character)
    return [{
      ...createGlyphGroup(name),
      ...group,
      name,
      text,
      size: Math.max(MIN_FONT_SIZE, Math.min(MAX_FONT_SIZE, Math.round(group.size || DEFAULT_FONT_SIZE))),
      lineHeight: Math.max(0.01, group.lineHeight || 1.25),
      sharp: Math.max(0, Math.min(100, Math.round(group.sharp ?? 80))),
      useOwnAtlas: name === 'Latin' ? false : group.useOwnAtlas === true,
    }]
  })
}

export function addGroup(groups: GlyphGroup[], name: string): GlyphGroup[] {
  const trimmed = name.trim()
  if (!trimmed || (trimmed !== 'Latin' && !hasCharsetCapacity(groups)) ||
      groups.some((group) => group.name.toLowerCase() === trimmed.toLowerCase())) return groups
  return normalizeGroups([...groups, createGlyphGroup(trimmed)])
}

export function updateGroupText(groups: GlyphGroup[], name: string, text: string): GlyphGroup[] {
  const others = new Set(Array.from(groups.filter((group) => group.name !== name).map((group) => group.text).join('')))
  return groups.map((group) => group.name === name
    ? { ...group, text: Array.from(normalizeGroupText(text)).filter((character) => !others.has(character)).join('') }
    : group)
}

export function parseGlyphGroups(serialized: string | null | undefined, fallbackText: string): GlyphGroup[] {
  if (!serialized) return [createGlyphGroup('Latin', fallbackText)]
  try {
    const parsed: unknown = JSON.parse(serialized)
    if (!Array.isArray(parsed)) throw new Error('Invalid glyph groups')
    return normalizeGroups(parsed.filter((value): value is GlyphGroup =>
      value !== null && typeof value === 'object' &&
      typeof value.name === 'string' && typeof value.text === 'string'))
  } catch {
    return [createGlyphGroup('Latin', fallbackText)]
  }
}
