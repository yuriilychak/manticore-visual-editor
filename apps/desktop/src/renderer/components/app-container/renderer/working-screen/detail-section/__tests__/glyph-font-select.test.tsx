import { expect, jest, test } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react';

import GlyphFontSelect from '../bitmap-font-details/edit-bitmap-font-dialog/edit-content/left-bar/glyph-font-select';

import '@bitmap-font/__tests__/editor-i18n';

test('selects the first attached font and allows choosing another for the charset', () => {
  const fonts = [
    { family: 'First Family', sourceName: 'First attached font', sourceIndex: 0 },
    { family: 'Second Family', sourceName: 'Second attached font', sourceIndex: 1 }
  ];
  const onChange = jest.fn();
  render(<GlyphFontSelect fonts={fonts} id="fontSourceIndex" value={0} onChange={onChange} />);

  const dropdown = screen.getByRole('combobox', { name: 'Font for charset' });
  expect(dropdown).toHaveTextContent('First attached font');

  fireEvent.mouseDown(dropdown);
  fireEvent.click(screen.getByRole('option', { name: 'Second attached font' }));
  expect(onChange).toHaveBeenCalledWith(1, 'fontSourceIndex');
});
