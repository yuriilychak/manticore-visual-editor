import { expect, jest, test } from '@jest/globals';
import { fireEvent, render, screen, within } from '@testing-library/react';

import type { Effects } from '../../../effects';

import StrokeConfig from '../stroke-config';

import '@bitmap-font/__tests__/editor-i18n';

jest.mock('@bitmap-font/forms/form-fill', () => () => null);
jest.mock('@bitmap-font/store/effect-drafts', () => ({ applyEffect: jest.fn() }));
jest.mock('../../use-fill-fields', () => ({ useFillFields: () => ({}) }));

test('stroke controls dispatch a single patch with the field name and typed value', () => {
  const dispatch = jest.fn();
  const draft: Effects['stroke'] = {
    key: 'stroke',
    enabled: true,
    dirty: false,
    value: {
      width: 1,
      scaleWithFont: false,
      lineCap: 'butt',
      lineJoin: 'miter',
      strokeType: 0,
      type: 0,
      color: '#000000',
      gradient: { type: 0, angle: 0, palette: [] },
      patternTexture: { buffer: new ArrayBuffer(0), src: '', repetition: 'repeat', scale: 1 }
    }
  };
  render(<StrokeConfig draft={draft} dispatch={dispatch} />);

  fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '2.5' } });
  fireEvent.click(screen.getByLabelText('Scale'));
  for (const name of ['Stroke line cap', 'Stroke line join']) {
    const group = screen.getByRole('radiogroup', { name });
    fireEvent.click(within(group).getByRole('radio', { name: 'Round' }));
  }

  expect(dispatch.mock.calls).toEqual([
    [{ type: 'changeStroke', patch: { width: 2.5 } }],
    [{ type: 'changeStroke', patch: { scaleWithFont: true } }],
    [{ type: 'changeStroke', patch: { lineCap: 'round' } }],
    [{ type: 'changeStroke', patch: { lineJoin: 'round' } }]
  ]);
});
