import { expect, jest, test } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';

import en from '../../../../../../../../../../../public/locales/en.json';
import es from '../../../../../../../../../../../public/locales/es.json';

import CompositField from '../composit-field';

test.each(['en', 'es'] as const)('translates the checkbox and help while keeping the change ID in %s', async (lng) => {
  const i18n = createInstance();
  const translation = { en, es }[lng];
  await i18n.init({ lng, resources: { [lng]: { translation } } });
  const onChange = jest.fn();
  render(
    <I18nextProvider i18n={i18n}>
      <CompositField id="composit" value={false} onChange={onChange} />
    </I18nextProvider>
  );

  fireEvent.click(screen.getByRole('checkbox', { name: translation.bitmapFont.composit }));
  expect(onChange).toHaveBeenCalledWith(true, 'composit');
  const help = screen.getByRole('button', { name: translation.bitmapFont.compositHelp });
  expect(help.parentElement).toHaveStyle({ gap: '4px' });
  expect(screen.getByText(translation.bitmapFont.composit)).toHaveStyle({ fontSize: '0.75rem' });
  fireEvent.mouseOver(help);
  expect(await screen.findByRole('tooltip')).toHaveTextContent(translation.bitmapFont.compositDescription);
});
