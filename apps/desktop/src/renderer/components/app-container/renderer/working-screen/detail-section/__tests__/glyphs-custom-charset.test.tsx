import { expect, jest, test } from '@jest/globals'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { addGlyphGroup } from 'src/store/legend'

import Glyphs from '../bitmap-font-details/edit-bitmap-font-dialog/editor/app/layout/left-bar/components/glyphs'

jest.mock('src/store/legend', () => {
  const makeGroup = (name: string, text = '') => ({
    name,
    text,
    fontSourceIndex: null,
    size: 72,
    lineHeight: 1.25,
    sharp: 80,
    useOwnAtlas: false,
  })
  let groups = [makeGroup('Latin', 'ABC')]
  return {
    CHARSET_PRESETS: { Latin: 'ABC' },
    MAX_ADDITIONAL_CHARSETS: 64,
    useGlyphGroups: () => groups,
    useFontResources: () => [],
    addGlyphGroup: jest.fn((name: string) => {
      groups = [...groups, makeGroup(name)]
    }),
    applyGlyphGroup: jest.fn(),
    removeGlyphGroup: jest.fn(),
  }
})

test('typing a charset name adds a group and focuses its characters', async () => {
  const scrollIntoView = jest.fn()
  const originalScrollIntoView = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView')
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value: scrollIntoView,
  })

  try {
    render(<Glyphs />)
    const input = screen.getByRole('combobox', { name: 'Charsets' })
    fireEvent.change(input, { target: { value: 'Smiles' } })
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' })

    await waitFor(() => expect(addGlyphGroup).toHaveBeenCalledWith('Smiles'))
    const group = Array.from(document.querySelectorAll('fieldset')).find(
      (fieldset) => fieldset.querySelector('legend')?.textContent?.includes('Smiles'),
    )
    const characters = group?.querySelector('textarea')
    expect(characters).toHaveFocus()
    expect(scrollIntoView).toHaveBeenCalled()
  } finally {
    if (originalScrollIntoView) {
      Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', originalScrollIntoView)
    }
    else Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView')
  }
})
