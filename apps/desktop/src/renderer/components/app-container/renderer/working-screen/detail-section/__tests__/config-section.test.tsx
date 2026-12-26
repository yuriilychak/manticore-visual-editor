import { expect, test } from '@jest/globals'
import { fireEvent, render, screen } from '@testing-library/react'

import ConfigSection from '../bitmap-font-details/edit-bitmap-font-dialog/editor/app/components/config-section'

test('font settings can be collapsed and expanded', () => {
  render(<ConfigSection title='Font'>Font settings</ConfigSection>)

  const summary = screen.getByText('Font', { selector: 'p' }).closest('[aria-expanded]')
  expect(summary).toHaveAttribute('aria-expanded', 'true')

  fireEvent.click(summary!)
  expect(summary).toHaveAttribute('aria-expanded', 'false')

  fireEvent.click(summary!)
  expect(summary).toHaveAttribute('aria-expanded', 'true')
})
