import { expect, jest, test } from '@jest/globals';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';

import en from '../../../../../../../../../../public/locales/en.json';
import es from '../../../../../../../../../../public/locales/es.json';

import RadioGroupField from '../radio-group-field';

test.each([
  ['en', 'Type', 'Gradient type', 'Linear'],
  ['es', 'Tipo', 'Tipo de degradado', 'Lineal']
])('localizes radio labels and returns the original numeric value and ID in %s', async (lng, label, group, option) => {
  const i18n = createInstance();
  await i18n.init({ lng, resources: { en: { translation: en }, es: { translation: es } } });
  const onChange = jest.fn();
  render(
    <I18nextProvider i18n={i18n}>
      <RadioGroupField
        id="type"
        ariaLabelKey="gradientType"
        options={{ linear: 0, radial: 1 }}
        value={1}
        onChange={onChange}
      />
    </I18nextProvider>
  );
  expect(screen.getByText(label)).toBeVisible();
  const radios = screen.getByRole('radiogroup', { name: group });
  fireEvent.click(within(radios).getByRole('radio', { name: option }));
  expect(onChange).toHaveBeenCalledWith(0, 'type');
});
