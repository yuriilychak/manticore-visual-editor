import { expect, jest, test } from '@jest/globals';
import { act, render, screen } from '@testing-library/react';
import i18n from 'i18next';

import { RightBarSection } from '../../../right-bar/right-bar-section';

import ConfigSection from '../../config-section';

import Sidebar from '../sidebar';

import '@bitmap-font/__tests__/editor-i18n';

test('loading and ready sections share their localized titles after a language change', async () => {
  const apply = jest.fn();
  const editor = (phase: 'loading' | 'ready') => (
    <>
      <Sidebar sidebar="fontConfig" phase={phase} width="256px">
        <ConfigSection section="globalMetric">Metrics</ConfigSection>
      </Sidebar>
      <Sidebar sidebar="styleConfig" phase={phase} width="300px">
        <RightBarSection
          expanded
          onExpand={jest.fn()}
          enabled={false}
          onToggle={jest.fn()}
          section="stroke"
          onApply={apply}
        >
          Stroke
        </RightBarSection>
      </Sidebar>
      <Sidebar sidebar="imageGlyphs" phase={phase} width="300px">
        Images
      </Sidebar>
    </>
  );
  const { rerender } = render(editor('loading'));
  for (const title of ['Font', 'Glyphs', 'Global Metric Adjustments', 'Fill', 'Image Glyph List']) {
    const checkbox = screen.getByLabelText(title);
    expect(checkbox).toBeDisabled();
    expect(checkbox).toBeChecked();
  }
  for (const title of ['Outline', 'Shadow', 'Inner Shadow']) {
    const checkbox = screen.getByLabelText(title);
    expect(checkbox).toBeDisabled();
    expect(checkbox).toBePartiallyChecked();
  }
  screen.getByText('Global Metric Adjustments');
  screen.getByText('Outline');
  await act(async () => {
    await i18n.changeLanguage('es');
  });
  for (const label of [
    'Configuración de fuente',
    'Fuente',
    'Glifos',
    'Ajustes de métricas globales',
    'Configuración de estilo',
    'Relleno',
    'Contorno',
    'Sombra',
    'Sombra interior',
    'Glifos de imagen'
  ])
    screen.getByText(label);
  rerender(editor('ready'));
  screen.getByRole('button', { name: 'Ajustes de métricas globales' });
  screen.getByRole('button', { name: 'Contorno' });
  const stroke = screen.getByRole('checkbox', { name: 'Contorno' });
  expect(stroke).toBeEnabled();
  expect(stroke).not.toBeChecked();
  expect(stroke).not.toBePartiallyChecked();
  expect(screen.getByRole('checkbox', { name: 'Ajustes de métricas globales' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Aplicar Contorno' })).toHaveAttribute(
    'title',
    'Aplicar cambios del efecto'
  );
});
