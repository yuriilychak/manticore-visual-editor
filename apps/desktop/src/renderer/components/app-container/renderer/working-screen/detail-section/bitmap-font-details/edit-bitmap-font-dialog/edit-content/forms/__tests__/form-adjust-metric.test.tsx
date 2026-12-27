import { expect, jest, test } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';

import en from '../../../../../../../../../../public/locales/en.json';

import FormAdjustMetric from '../form-adjust-metric';

test('reports changes for all three metrics through the same callback', async () => {
  const i18n = createInstance();
  await i18n.init({ lng: 'en', resources: { en: { translation: en } } });
  const onChange = jest.fn();
  const value = { xAdvance: 12, xOffset: 3, yOffset: 4 };
  render(
    <I18nextProvider i18n={i18n}>
      <FormAdjustMetric value={value} onChange={onChange} />
    </I18nextProvider>
  );

  for (const id of ['xAdvance', 'xOffset', 'yOffset'] as const) {
    const input = screen.getByRole('spinbutton', { name: en.bitmapFont[id] });
    expect(input).toHaveValue(value[id]);
    fireEvent.change(input, { target: { value: String(-value[id]) } });
    expect(onChange).toHaveBeenLastCalledWith(-value[id], id);
  }
});
