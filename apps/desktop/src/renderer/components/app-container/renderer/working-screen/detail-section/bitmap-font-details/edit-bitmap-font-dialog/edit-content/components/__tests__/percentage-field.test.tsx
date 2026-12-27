import { expect, jest, test } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';

import en from '../../../../../../../../../../public/locales/en.json';
import es from '../../../../../../../../../../public/locales/es.json';

import PercentageField from '../percentage-field';

test.each([
  ['en', 'Sharp'],
  ['es', 'Nitidez']
])('shows the percentage and reports the numeric value and field ID in %s', async (lng, label) => {
  const i18n = createInstance();
  await i18n.init({ lng, resources: { en: { translation: en }, es: { translation: es } } });
  const onChange = jest.fn();
  render(
    <I18nextProvider i18n={i18n}>
      <PercentageField id="sharp" value={25} onChange={onChange} />
    </I18nextProvider>
  );

  expect(screen.getByText('25%')).toBeInTheDocument();
  fireEvent.change(screen.getByRole('slider', { name: label }), { target: { value: '75' } });
  expect(onChange).toHaveBeenCalledWith(75, 'sharp');
});
