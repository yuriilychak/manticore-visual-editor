import { createGlyphGroup } from '@bitmap-font/store/glyph-groups';
import { expect, jest, test } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react';
import i18n from 'i18next';

import Glyphs from '../glyphs';

import '@bitmap-font/__tests__/editor-i18n';

jest.mock('@bitmap-font/store', () => ({
  CHARSET_PRESETS: { Latin: 'ABC', Greek: 'Ω' },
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
    expect(input).toHaveAttribute('placeholder', 'Select a preset or type a name and press Enter');
    screen.getByText('Attach a font to render glyphs.');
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
    expect(group).toHaveStyle({ display: 'flex', gap: '8px', padding: '8px' });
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
    expect(input).toHaveAttribute('placeholder', 'Remove a charset to add another');
    screen.getByText('Maximum 64 additional charsets');
    expect(screen.queryByText('Attach a font to render glyphs.')).not.toBeInTheDocument();
  } finally {
    if (originalScrollIntoView) {
      Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', originalScrollIntoView);
    } else Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
  }
});

test('Spanish charset labels preserve preset identifiers and custom names', async () => {
  const onChange = jest.fn();
  const dispatch = jest.fn();
  const getOptionDisabled = () => false;
  render(
    <Glyphs
      groups={[createGlyphGroup('Latin'), createGlyphGroup('My symbols')]}
      names={['Latin', 'My symbols']}
      fonts={[]}
      drafts={new Map()}
      dispatch={dispatch}
      onChange={onChange}
      getOptionDisabled={getOptionDisabled}
      focusGroup={null}
      atCharsetLimit={false}
    />
  );
  await act(async () => {
    await i18n.changeLanguage('es');
  });
  screen.getByRole('button', { name: 'Glifos' });
  screen.getByRole('button', { name: 'Aplicar el conjunto Latino' });
  screen.getByRole('button', { name: 'Eliminar el conjunto My symbols' });
  const input = screen.getByRole('combobox', { name: 'Conjuntos de caracteres' });
  fireEvent.change(input, { target: { value: 'Grie' } });
  fireEvent.click(screen.getByRole('option', { name: 'Griego' }));
  expect(onChange.mock.calls[0][1]).toEqual(['Latin', 'My symbols', 'Greek']);
});
