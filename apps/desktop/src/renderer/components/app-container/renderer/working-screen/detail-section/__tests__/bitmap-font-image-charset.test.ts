import { createGlyphGroup, getGroupsText, includeCharactersInLatin } from '../bitmap-font-details/editor/store/legend/glyph-groups'

test('enabled image characters join the Latin charset when absent', () => {
  const groups = [createGlyphGroup('Latin', 'ABC'), createGlyphGroup('Symbols', '☆')]
  const updated = includeCharactersInLatin(groups, ['★', '☆'])

  expect(updated[0].text).toBe('ABC★')
  expect(updated[1].text).toBe('☆')
  expect(getGroupsText(updated)).toBe('ABC★☆')
})
