import { expect, jest, test } from '@jest/globals';
import { FillType } from '@snowb/font-engine';
import { fireEvent, render, renderHook, screen, within } from '@testing-library/react';

import type { EffectAction } from '../../../effects';
import { readEffects } from '../../../store/effect-drafts';
import { useEffectConfigs } from '../../../use-effect-configs';

import StrokeConfig from '../stroke-config';

import '@bitmap-font/__tests__/editor-i18n';

jest.mock('@bitmap-font/forms/form-gradient', () => () => null);
jest.mock('@bitmap-font/forms/form-image', () => () => null);
jest.mock(
  '@bitmap-font/components/wrapped-sketch-picker',
  () =>
    function MockPicker({ open, onChange }: { open: boolean; onChange: (color: string) => void }) {
      return open ? <button onClick={() => onChange('#abcdef')}>Pick color</button> : null;
    }
);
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
  const dispatch = jest.fn<(action: EffectAction) => void>();
  const effects = readEffects();
  effects.stroke.enabled = effects.stroke.expanded = true;
  effects.stroke.value.lineCap = 'butt';
  effects.stroke.value.lineJoin = 'miter';
  const { result } = renderHook(() => useEffectConfigs(effects, dispatch));
  render(<StrokeConfig {...result.current!.stroke} />);

  fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '2.5' } });
  const scale = screen.getByLabelText('Scale');
  expect(scale.closest('label')).toHaveStyle({ flexDirection: 'column-reverse' });
  fireEvent.click(scale);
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

test('stroke fill color and type use the same callback with distinct field IDs', () => {
  const dispatch = jest.fn<(action: EffectAction) => void>();
  const effects = readEffects();
  effects.stroke.enabled = effects.stroke.expanded = true;
  const { result } = renderHook(() => useEffectConfigs(effects, dispatch));
  render(<StrokeConfig {...result.current!.stroke} />);

  fireEvent.click(screen.getByRole('button', { name: 'Color' }));
  fireEvent.click(screen.getByRole('button', { name: 'Pick color' }));
  const group = screen.getByRole('radiogroup', { name: 'Fill Type' });
  fireEvent.click(within(group).getByRole('radio', { name: 'Gradient' }));
  const changes = dispatch.mock.calls.map(([action]) => {
    expect(action).toMatchObject({ type: 'changeFill', key: 'stroke' });
    return action.type === 'changeFill' && action.update(effects.stroke.value);
  });
  expect(changes).toEqual([{ color: '#abcdef' }, { type: FillType.GRADIENT }]);
});

test('stroke radio fields share the section’s 8px vertical gap', () => {
  const effects = readEffects();
  effects.stroke.enabled = effects.stroke.expanded = true;
  const dispatch = jest.fn();
  const { result } = renderHook(() => useEffectConfigs(effects, dispatch));
  render(<StrokeConfig {...result.current!.stroke} />);

  const groups = screen.getAllByRole('radiogroup');
  expect(groups).toHaveLength(3);
  const section = groups[0].parentElement?.parentElement;
  expect(section).toHaveStyle({ display: 'flex', flexDirection: 'column', gap: '8px' });
  for (const group of groups) {
    expect(group.parentElement?.parentElement).toBe(section);
  }
});
