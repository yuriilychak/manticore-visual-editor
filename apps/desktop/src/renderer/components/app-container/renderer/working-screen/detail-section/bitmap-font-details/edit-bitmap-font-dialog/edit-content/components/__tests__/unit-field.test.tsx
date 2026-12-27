import { expect, jest, test } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';

import en from '../../../../../../../../../../public/locales/en.json';
import es from '../../../../../../../../../../public/locales/es.json';

import UnitField from '../unit-field';

test.each([
  ['en', 'Font Size', 'Line Height'],
  ['es', 'Tamaño de fuente', 'Altura de línea']
])('uses translated labels and stable change IDs in %s', async (lng, sizeLabel, heightLabel) => {
  const i18n = createInstance();
  await i18n.init({ lng, resources: { en: { translation: en }, es: { translation: es } } });
  const onChange = jest.fn();
  render(
    <I18nextProvider i18n={i18n}>
      <UnitField id="fontSize" value={24} onChange={onChange} />
      <UnitField id="lineHeight" value={30} onChange={onChange} />
    </I18nextProvider>
  );

  fireEvent.change(screen.getByRole('spinbutton', { name: sizeLabel }), { target: { value: '32' } });
  fireEvent.change(screen.getByRole('spinbutton', { name: heightLabel }), { target: { value: '40' } });
  expect(onChange.mock.calls).toEqual([
    [32, 'fontSize'],
    [40, 'lineHeight']
  ]);
});
