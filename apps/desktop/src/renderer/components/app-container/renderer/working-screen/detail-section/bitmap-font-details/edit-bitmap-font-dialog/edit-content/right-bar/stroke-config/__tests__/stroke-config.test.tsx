import { expect, jest, test } from '@jest/globals';
import { fireEvent, render, renderHook, screen, within } from '@testing-library/react';

import { readEffects } from '../../../store/effect-drafts';
import { useEffectConfigs } from '../../../use-effect-configs';

import StrokeConfig from '../stroke-config';

import '@bitmap-font/__tests__/editor-i18n';

jest.mock('@bitmap-font/forms/form-fill', () => () => null);
jest.mock('@snowb/font-core', () => ({
  getFontBaselinesFromCanvas: () => ({
    lineHeight: 1,
    middle: 0,
    hanging: 0,
    top: 0,
    alphabetic: 0,
    ideographic: 0,
    bottom: 0
  })
}));

test('stroke controls dispatch a single patch with the field name and typed value', () => {
  const dispatch = jest.fn();
  const effects = readEffects();
  effects.stroke.enabled = effects.stroke.expanded = true;
  effects.stroke.value.lineCap = 'butt';
  effects.stroke.value.lineJoin = 'miter';
  const { result } = renderHook(() => useEffectConfigs(effects, dispatch));
  render(<StrokeConfig {...result.current!.stroke} />);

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
