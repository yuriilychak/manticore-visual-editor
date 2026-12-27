import { expect, test } from '@jest/globals';
import { render, screen } from '@testing-library/react';

import CanvasSpinner from '../canvas-spinner';
import { SavingContext } from '../saving-context';

import '@bitmap-font/__tests__/editor-i18n';

test('only busy canvases animate during Apply and both animate during Save', () => {
  const canvases = (saving: boolean, applying: boolean) => (
    <SavingContext value={saving}>
      <CanvasSpinner canvas="atlas" loading={applying} />
      <CanvasSpinner canvas="preview" loading={false} />
    </SavingContext>
  );

  const { rerender } = render(canvases(false, true));
  expect(screen.getAllByRole('progressbar')).toHaveLength(1);
  rerender(canvases(true, false));
  expect(screen.getAllByRole('progressbar')).toHaveLength(2);
  rerender(canvases(false, false));
  expect(screen.queryByRole('progressbar')).toBeNull();
});
