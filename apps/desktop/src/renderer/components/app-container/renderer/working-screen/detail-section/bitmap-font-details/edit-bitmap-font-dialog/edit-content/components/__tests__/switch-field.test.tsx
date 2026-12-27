import { expect, jest, test } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';

import en from '../../../../../../../../../../public/locales/en.json';
import es from '../../../../../../../../../../public/locales/es.json';

import SwitchField from '../switch-field';

test.each([
  ['en', 'Use own atlas'],
  ['es', 'Usar un atlas propio']
])('localizes the switch and reports a boolean with the same ID in %s', async (lng, label) => {
  const i18n = createInstance();
  await i18n.init({ lng, resources: { en: { translation: en }, es: { translation: es } } });
  const onChange = jest.fn();
  const field = (disabled: boolean) => (
    <I18nextProvider i18n={i18n}>
      <SwitchField id="useOwnAtlas" value={false} disabled={disabled} onChange={onChange} />
    </I18nextProvider>
  );
  const { rerender } = render(field(true));
  expect(screen.getByLabelText(label)).toBeDisabled();
  rerender(field(false));
  fireEvent.click(screen.getByLabelText(label));
  expect(onChange).toHaveBeenCalledWith(true, 'useOwnAtlas');
});
