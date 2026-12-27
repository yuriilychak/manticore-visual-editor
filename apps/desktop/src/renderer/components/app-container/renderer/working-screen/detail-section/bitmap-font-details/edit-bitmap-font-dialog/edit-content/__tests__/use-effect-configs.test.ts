import { expect, jest, test } from '@jest/globals';
import { FillType } from '@snowb/font-engine';
import { act, renderHook } from '@testing-library/react';
import { useReducer } from 'react';

import { editReducer, INITIAL_STATE } from '../reducer';
import { readEffects } from '../store/effect-drafts';
import { styleStore$ } from '../store/style-store';
import { useEffectConfigs } from '../use-effect-configs';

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

function useEditorEffects() {
  const [state, dispatch] = useReducer(editReducer, INITIAL_STATE, (state) => ({ ...state, effects: readEffects() }));
  return useEffectConfigs(state.effects, dispatch)!;
}

test('editing and applying the stroke preserves unrelated section props', () => {
  const { result } = renderHook(useEditorEffects);
  const before = result.current;
  const width = before.stroke.value.width + 2;
  act(() => result.current.stroke.onChange(width, 'width'));
  expect(result.current.stroke.value.width).toBe(width);
  expect(result.current.stroke.controls.applyDisabled).toBe(false);
  expect(styleStore$.style.stroke.width.get()).toBe(before.stroke.value.width);
  act(() => result.current.stroke.controls.onApply());
  expect(styleStore$.style.stroke.width.get()).toBe(width);
  expect(result.current.stroke.controls.applyDisabled).toBe(true);
  expect(result.current.stroke.fields).toBe(before.stroke.fields);
  expect(result.current.fill).toBe(before.fill);
  expect(result.current.shadow).toBe(before.shadow);
  expect(result.current.innerShadow).toBe(before.innerShadow);
});

test('expansion is independent of edits and toggling a shadow updates both flags', () => {
  const { result } = renderHook(useEditorEffects);
  const before = result.current;
  act(() => result.current.innerShadow.controls.onExpand(true));
  expect(result.current.innerShadow.controls).toMatchObject({ expanded: true, enabled: false, applyDisabled: true });
  act(() => result.current.innerShadow.controls.onToggle!());
  expect(result.current.innerShadow.controls).toMatchObject({ expanded: true, enabled: true, applyDisabled: false });
  act(() => result.current.innerShadow.onChange(12, 'blur'));
  act(() => result.current.innerShadow.onChange('#123456', 'color'));
  act(() => result.current.innerShadow.controls.onToggle!());
  expect(result.current.innerShadow.controls).toMatchObject({ expanded: false, enabled: false });
  expect(result.current.innerShadow.value).toMatchObject({ blur: 12, color: '#123456' });
  expect(result.current.shadow).toBe(before.shadow);
});

test.each(['fill', 'stroke'] as const)('Apply keeps %s stops in offset order after insertion and dragging', (key) => {
  const { result } = renderHook(useEditorEffects);
  const { fields } = result.current[key];
  act(() => {
    fields.onChange(FillType.GRADIENT, 'type');
    fields.onGradientColorAdd(0.75, '#112233');
    fields.onGradientColorAdd(0.25, '#445566');
  });
  act(() => result.current[key].controls.onApply());
  const applied = styleStore$.style[key].gradient.palette;
  expect(applied.get().map((stop) => stop.offset)).toEqual([0, 0.25, 0.75, 1]);

  const palette = result.current[key].value.gradient.palette;
  const moved = palette.map((stop) => (stop.offset === 0.25 ? { ...stop, offset: 0.9 } : stop));
  act(() => fields.onGradientPaletteUpdate(moved));
  act(() => result.current[key].controls.onApply());
  expect(applied.get().map((stop) => stop.offset)).toEqual([0, 0.75, 0.9, 1]);
  expect(applied.get()[2]).toEqual(moved.find((stop) => stop.color === '#445566'));
});
