import { expect, jest, test } from '@jest/globals';
import { render, screen, within } from '@testing-library/react';

import { INITIAL_WORKSPACE } from '../../reducer';

import Preview from '../preview';

import '@bitmap-font/__tests__/editor-i18n';

jest.mock('../preview-canvas', () => () => null);
jest.mock('@bitmap-font/store', () => ({
  getOpentype: () => null,
  useFontSize: () => 24,
  useGlyphDataVersion: () => 0,
  useGlyphForLetter: (letter: string) => letter && { letter, adjustMetric: { xAdvance: 1, xOffset: 2, yOffset: 3 } },
  useGlyphKerning: () => -2,
  useImageGlyphs: () => [],
  useOutputFont: () => ({ size: 24, lineHeight: 30 }),
  usePreviewText: () => 'AV'
}));

test('preview groups the selected glyph metrics and pair kerning under their legends', () => {
  const props = { ...INITIAL_WORKSPACE, selectLetter: 'A', font: null, error: null, dispatch: jest.fn() };
  const { container, rerender } = render(<Preview {...props} selectNextLetter="V" />);
  expect(container.firstElementChild).toHaveStyle({ display: 'flex', gap: '4px' });
  const glyphs = screen.getByRole('textbox', { name: 'Glyphs' });
  expect(glyphs.parentElement).toHaveStyle({
    paddingTop: '4px',
    paddingBottom: '4px',
    paddingLeft: '8px',
    paddingRight: '8px',
    fontSize: '0.75rem'
  });
  const adjustment = screen.getByRole('group', { name: '"A" Adjustment' });
  expect(within(adjustment).getAllByRole('spinbutton')).toHaveLength(3);
  const kerning = screen.getByRole('group', { name: '"A" - "V" Kerning' });
  expect(within(kerning).getByRole('spinbutton', { name: 'Amount' })).toHaveValue(-2);
  rerender(<Preview {...props} />);
  expect(screen.queryByRole('group', { name: /Kerning/ })).not.toBeInTheDocument();
});
