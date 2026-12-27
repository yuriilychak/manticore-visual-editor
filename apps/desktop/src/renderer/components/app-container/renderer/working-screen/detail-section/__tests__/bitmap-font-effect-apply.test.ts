import { updateEffects } from '@bitmap-font/effects';
import { applyEffect, readEffects } from '@bitmap-font/store/effect-drafts';

import {
  resetStyleStore,
  setFontSize,
  setFontSizeRange,
  setOutputFontSize,
  styleStore$
} from '../bitmap-font-details/edit-bitmap-font-dialog/edit-content/store/style-store';

jest.mock('@snowb/font-core', () => ({
  getFontBaselinesFromCanvas: () => ({
    lineHeight: 1.25,
    middle: 0,
    hanging: 0,
    top: 0,
    alphabetic: 0,
    ideographic: 0,
    bottom: 0
  })
}));
jest.mock('@snowb/browser-core', () => ({}));

beforeEach(() => {
  resetStyleStore();
});

test('font size defaults to 24 and stays within 4..128', () => {
  expect(styleStore$.style.font.size.get()).toBe(24);
  expect(styleStore$.outputFont.size.get()).toBe(24);
  setOutputFontSize(200);
  setFontSizeRange([1, 200]);
  expect(styleStore$.outputFont.size.get()).toBe(128);
  expect(styleStore$.outputFont.sizeRange.get()).toEqual([4, 128]);
  setFontSize(1);
  setOutputFontSize(1);
  setFontSizeRange([1, 1]);
  expect(styleStore$.style.font.size.get()).toBe(4);
  expect(styleStore$.outputFont.size.get()).toBe(4);
  expect(styleStore$.outputFont.sizeRange.get()).toEqual([4, 4]);
});

test('fill edits stay in the draft until Apply', () => {
  const original = styleStore$.style.fill.color.get();
  const effects = readEffects();
  const edited = updateEffects(effects, { type: 'changeFill', key: 'fill', update: () => ({ color: '#ff0000' }) });
  expect(edited.stroke).toBe(effects.stroke);
  expect(effects.fill.value.color).toBe(original);
  expect(edited.fill.dirty).toBe(true);
  expect(styleStore$.style.fill.color.get()).toBe(original);
  applyEffect(edited.fill, (action) => expect(updateEffects(edited, action).fill.dirty).toBe(false));
  expect(styleStore$.style.fill.color.get()).toBe('#ff0000');
});

test('enabling a shadow and editing it commit together', () => {
  const effects = readEffects();
  const enabled = updateEffects(effects, { type: 'enableEffect', key: 'shadow', enabled: true });
  const edited = updateEffects(enabled, { type: 'changeShadow', key: 'shadow', patch: { blur: 12 } });
  expect(edited.innerShadow).toBe(effects.innerShadow);
  expect(styleStore$.style.useShadow.get()).toBe(false);
  expect(styleStore$.style.shadow.blur.get()).toBe(effects.shadow.value.blur);
  applyEffect(edited.shadow, jest.fn());
  expect(styleStore$.style.useShadow.get()).toBe(true);
  expect(styleStore$.style.shadow.blur.get()).toBe(12);
});
