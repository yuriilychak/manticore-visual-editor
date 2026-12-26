import { expect, jest, test } from '@jest/globals'
import { fireEvent, render, screen } from '@testing-library/react'

import GlyphFontSelect from '../bitmap-font-details/edit-bitmap-font-dialog/editor/app/layout/left-bar/components/glyph-font-select'

jest.mock('src/store/legend', () => ({
  useFontResources: () => [
    { family: 'First Family', sourceName: 'First attached font', sourceIndex: 0 },
    { family: 'Second Family', sourceName: 'Second attached font', sourceIndex: 1 },
  ],
}), { virtual: true })

test('selects the first attached font and allows choosing another for the charset', () => {
  const onChange = jest.fn<(index: number) => void>()
  render(<GlyphFontSelect sourceIndex={0} onChange={onChange} />)

  const dropdown = screen.getByRole('combobox', { name: 'Font for charset' })
  expect(dropdown).toHaveTextContent('First attached font')

  fireEvent.mouseDown(dropdown)
  fireEvent.click(screen.getByRole('option', { name: 'Second attached font' }))
  expect(onChange).toHaveBeenCalledWith(1)
})
