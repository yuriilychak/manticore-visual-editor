import { expect, jest, test } from '@jest/globals';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';

import es from '../../../../../../../../../../public/locales/es.json';

import ColorInput from '../color-input';

jest.mock('../wrapped-sketch-picker', () => () => null);

test('the color swatch tooltip and label follow the localized field ID', async () => {
  const user = userEvent.setup();
  const i18n = createInstance();
  await i18n.init({ lng: 'es', resources: { es: { translation: es } } });
  const input = (id: string) => (
    <I18nextProvider i18n={i18n}>
      <ColorInput id={id} value="#112233" onChange={jest.fn()} showLabel />
    </I18nextProvider>
  );
  const { rerender } = render(input('color'));
  expect(screen.getByRole('button', { name: 'Color' })).toBeVisible();
  rerender(input('gradient'));
  expect(screen.getByText('Degradado')).toBeVisible();
  await user.hover(screen.getByRole('button', { name: 'Degradado' }));
  expect(await screen.findByRole('tooltip', {}, { timeout: 3000 })).toHaveTextContent('Degradado');
});
