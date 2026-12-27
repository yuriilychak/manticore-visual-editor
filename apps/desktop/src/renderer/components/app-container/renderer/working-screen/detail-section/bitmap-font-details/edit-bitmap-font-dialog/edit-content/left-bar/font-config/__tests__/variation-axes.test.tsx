import { expect, jest, test } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';

import en from '../../../../../../../../../../../public/locales/en.json';
import es from '../../../../../../../../../../../public/locales/es.json';

import VariationAxes from '../variation-axes';

test.each(['en', 'es'] as const)('reports axis and instance changes with the same ID in %s', async (lng) => {
  const i18n = createInstance();
  const translation = { en, es }[lng];
  await i18n.init({ lng, resources: { [lng]: { translation } } });
  const onChange = jest.fn();
  const coordinates = { wght: 700, wdth: 90 };
  render(
    <I18nextProvider i18n={i18n}>
      <VariationAxes
        id="variationSettings"
        value={{ wght: 400, wdth: 100 }}
        onChange={onChange}
        variationAxes={[{ tag: 'wght', name: 'Weight', minValue: 100, maxValue: 900, defaultValue: 400 }]}
        variationInstances={[{ name: '', coordinates }]}
      />
    </I18nextProvider>
  );

  fireEvent.change(screen.getByRole('slider', { name: 'Weight' }), { target: { value: '500' } });
  expect(onChange).toHaveBeenCalledWith({ wght: 500, wdth: 100 }, 'variationSettings');

  fireEvent.mouseDown(screen.getByRole('combobox', { name: translation.bitmapFont.variationSettings }));
  expect(screen.getByRole('option', { name: translation.bitmapFont.variationSettingsCustom })).toHaveAttribute(
    'aria-disabled',
    'true'
  );
  fireEvent.click(screen.getByRole('option', { name: i18n.t('bitmapFont.variationSettingsFallback', { index: 1 }) }));
  expect(onChange).toHaveBeenLastCalledWith(coordinates, 'variationSettings');
  expect(onChange.mock.calls[1][0]).not.toBe(coordinates);
});
