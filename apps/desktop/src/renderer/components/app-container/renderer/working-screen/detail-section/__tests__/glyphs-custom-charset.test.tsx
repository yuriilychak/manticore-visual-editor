import { createGlyphGroup } from '@bitmap-font/store/glyph-groups';
import { expect, jest, test } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react';

import Glyphs from '../bitmap-font-details/edit-bitmap-font-dialog/edit-content/left-bar/glyphs';

jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('@bitmap-font/store', () => ({
  CHARSET_PRESETS: { Latin: 'ABC' },
  MAX_ADDITIONAL_CHARSETS: 64
}));

test('typing a charset name adds a group and focuses its characters', () => {
  const scrollIntoView = jest.fn();
  const originalScrollIntoView = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView');
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value: scrollIntoView
  });

  try {
    const latin = createGlyphGroup('Latin');
    const props = {
      drafts: new Map(),
      dispatch: jest.fn(),
      groups: [latin],
      names: ['Latin'],
      fonts: [],
      atCharsetLimit: false,
      focusGroup: null,
      getOptionDisabled: () => false,
      onChange: jest.fn()
    };
    const { rerender } = render(<Glyphs {...props} />);
    const input = screen.getByRole('combobox', { name: 'Charsets' });
    expect(input).toHaveAttribute('placeholder', 'bitmapFont.charsetPlaceholder');
    screen.getByText('bitmapFont.attachFontToRenderGlyphs');
    fireEvent.change(input, { target: { value: 'Smiles' } });
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });

    expect(props.onChange).toHaveBeenCalledWith(expect.anything(), ['Latin', 'Smiles'], 'createOption', {
      option: 'Smiles'
    });
    rerender(
      <Glyphs {...props} groups={[latin, createGlyphGroup('Smiles')]} names={['Latin', 'Smiles']} focusGroup="Smiles" />
    );
    const group = Array.from(document.querySelectorAll('fieldset')).find((fieldset) =>
      fieldset.querySelector('legend')?.textContent?.includes('Smiles')
    );
    const characters = group?.querySelector('textarea');
    expect(characters).toHaveFocus();
    expect(scrollIntoView).toHaveBeenCalled();

    const getOptionDisabled = () => true;
    const fonts = [
      { family: 'Second', sourceIndex: 1 },
      { family: 'First', sourceIndex: 0 }
    ];
    rerender(<Glyphs {...props} fonts={fonts} atCharsetLimit getOptionDisabled={getOptionDisabled} />);
    expect(screen.getByRole('combobox', { name: 'Font for charset' })).toHaveTextContent('First');
    expect(fonts[0].family).toBe('Second');
    expect(input).toHaveAttribute('placeholder', 'bitmapFont.charsetLimitPlaceholder');
    screen.getByText('bitmapFont.charsetLimitHelp');
    expect(screen.queryByText('bitmapFont.attachFontToRenderGlyphs')).not.toBeInTheDocument();
  } finally {
    if (originalScrollIntoView) {
      Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', originalScrollIntoView);
    } else Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
  }
});
