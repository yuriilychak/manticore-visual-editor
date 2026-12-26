import { expect, test } from '@jest/globals'

import { addGroup, CHARSET_PRESETS, createGlyphGroup, getAtlasNames, getAtlasPageByLetter, getGroupsText, MAX_ADDITIONAL_CHARSETS, normalizeGroups, parseGlyphGroups, updateGroupText } from '../bitmap-font-details/edit-bitmap-font-dialog/editor/store/legend/glyph-groups'

test('preset and custom groups own each character only once', () => {
  const latin = createGlyphGroup('Latin', 'ABC')
  const groups = addGroup([latin], 'Greek')
  expect(groups[1].text).toContain('Α')
  expect(CHARSET_PRESETS.Greek).toContain('Α')
  expect(CHARSET_PRESETS.Latin).toContain('~')
  expect(CHARSET_PRESETS.Cyrillic).toContain('Ж')

  const custom = addGroup(groups, 'My symbols')
  const updated = updateGroupText(custom, 'My symbols', 'AΑ★😀😃😀')
  expect(updated[2].text).toBe('★😀😃')
  expect(getGroupsText(updated)).toContain('★😀😃')
  expect(updated.filter((group) => group.text.includes('A'))).toHaveLength(1)
})

test('saved groups retain settings and older projects become a Latin group', () => {
  expect(createGlyphGroup('Latin').size).toBe(24)
  const groups = parseGlyphGroups(JSON.stringify([{ ...createGlyphGroup('Custom', 'abc'), size: 32, sharp: 60 }]), '')
  expect(groups[0]).toMatchObject({ name: 'Custom', text: 'abc', size: 32, sharp: 60 })
  expect(parseGlyphGroups(undefined, 'xyz')[0]).toMatchObject({ name: 'Latin', text: 'xyz' })

  const overlapping = parseGlyphGroups(JSON.stringify([
    createGlyphGroup('Latin', 'ABC'),
    createGlyphGroup('Custom', 'BCD'),
  ]), '')
  expect(overlapping[1].text).toBe('D')
  expect(normalizeGroups([{ ...createGlyphGroup('Large'), size: 255 }])[0].size).toBe(128)
  expect(normalizeGroups([{ ...createGlyphGroup('Small'), size: 1 }])[0].size).toBe(4)
})

test('separate atlas pages follow enabled charsets and disabled charsets share Latin', () => {
  const latin = { ...createGlyphGroup('Latin', 'A'), useOwnAtlas: true }
  const greek = { ...createGlyphGroup('Greek', 'Ω'), useOwnAtlas: true }
  const groups = normalizeGroups([latin, greek])
  expect(groups[0].useOwnAtlas).toBe(false)
  expect(getAtlasNames(groups)).toEqual(['Latin', 'Greek'])
  expect(getAtlasPageByLetter(groups).get('Ω')).toBe(1)
  expect(getAtlasPageByLetter(groups).get('A')).toBeUndefined()

  const shared = normalizeGroups([latin, { ...greek, useOwnAtlas: false }])
  expect(getAtlasNames(shared)).toEqual(['Latin'])
  expect(getAtlasPageByLetter(shared).get('Ω')).toBeUndefined()
  expect(parseGlyphGroups(JSON.stringify(groups), '')[1].useOwnAtlas).toBe(true)
})

test('at most 64 additional charset groups can be added', () => {
  const groups = [createGlyphGroup('Latin'), ...Array.from({ length: MAX_ADDITIONAL_CHARSETS }, (_, index) => createGlyphGroup(`Group ${index}`))]
  expect(addGroup(groups, 'One more')).toBe(groups)
  expect(addGroup(groups.slice(0, -1), 'One more')).toHaveLength(MAX_ADDITIONAL_CHARSETS + 1)
  expect(parseGlyphGroups(JSON.stringify([...groups, createGlyphGroup('Old group')]), '')).toHaveLength(MAX_ADDITIONAL_CHARSETS + 2)
})
