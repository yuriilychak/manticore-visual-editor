import { expect, jest, test } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';

import en from '../../../../../../../../../../../../public/locales/en.json';
import es from '../../../../../../../../../../../../public/locales/es.json';

import CharactersField from '../characters-field';

test.each(['en', 'es'] as const)('reports typed and composed characters with the same ID in %s', async (lng) => {
  const i18n = createInstance();
  const translation = { en, es }[lng];
  await i18n.init({ lng, resources: { [lng]: { translation } } });
  const onChange = jest.fn();
  const inputRef = { current: null };
  render(
    <I18nextProvider i18n={i18n}>
      <CharactersField id="characters" value="" inputRef={inputRef} pendingApply onChange={onChange} />
    </I18nextProvider>
  );

  const input = screen.getByRole('textbox', { name: translation.bitmapFont.characters });
  expect(inputRef.current).toBe(input);
  expect(input.parentElement).toHaveStyle({
    paddingTop: '4px',
    paddingBottom: '4px',
    paddingLeft: '8px',
    paddingRight: '8px',
    fontSize: '0.75rem'
  });
  expect(input).toHaveAccessibleDescription(translation.bitmapFont.charactersHelp);
  fireEvent.change(input, { target: { value: 'A' } });
  fireEvent.compositionEnd(input, { target: { value: '字' } });
  expect(onChange.mock.calls).toEqual([
    ['A', 'characters'],
    ['字', 'characters']
  ]);
});
