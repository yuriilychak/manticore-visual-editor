import { expect, test } from '@jest/globals'

import { addGroup, CHARSET_PRESETS, createGlyphGroup, getGroupsText, parseGlyphGroups, updateGroupText } from '../BitmapFontDetails/editor/store/legend/glyphGroups'

test('preset and custom groups own each character only once', () => {
  const latin = createGlyphGroup('Latin', 'ABC')
  const groups = addGroup([latin], 'Greek')
  expect(groups[1].text).toContain('Α')
  expect(CHARSET_PRESETS.Greek).toContain('Α')
  expect(CHARSET_PRESETS.Latin).toContain('~')
  expect(CHARSET_PRESETS.Cyrillic).toContain('Ж')

  const custom = addGroup(groups, 'My symbols')
  const updated = updateGroupText(custom, 'My symbols', 'AΑ★')
  expect(updated[2].text).toBe('★')
  expect(getGroupsText(updated)).toContain('★')
  expect(updated.filter((group) => group.text.includes('A'))).toHaveLength(1)
})

test('saved groups retain settings and older projects become a Latin group', () => {
  const groups = parseGlyphGroups(JSON.stringify([{ ...createGlyphGroup('Custom', 'abc'), size: 32, sharp: 60 }]), '')
  expect(groups[0]).toMatchObject({ name: 'Custom', text: 'abc', size: 32, sharp: 60 })
  expect(parseGlyphGroups(undefined, 'xyz')[0]).toMatchObject({ name: 'Latin', text: 'xyz' })

  const overlapping = parseGlyphGroups(JSON.stringify([
    createGlyphGroup('Latin', 'ABC'),
    createGlyphGroup('Custom', 'BCD'),
  ]), '')
  expect(overlapping[1].text).toBe('D')
})
