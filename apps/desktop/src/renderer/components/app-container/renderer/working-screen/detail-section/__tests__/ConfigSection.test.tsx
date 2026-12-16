import { expect, test } from '@jest/globals'
import { fireEvent, render, screen } from '@testing-library/react'

import ConfigSection from '../BitmapFontDetails/editor/app/components/ConfigSection'

test('font settings can be collapsed and expanded', () => {
  render(<ConfigSection title='Font'>Font settings</ConfigSection>)

  const summary = screen.getByText('Font', { selector: 'p' }).closest('[aria-expanded]')
  expect(summary).toHaveAttribute('aria-expanded', 'true')

  fireEvent.click(summary!)
  expect(summary).toHaveAttribute('aria-expanded', 'false')

  fireEvent.click(summary!)
  expect(summary).toHaveAttribute('aria-expanded', 'true')
})
