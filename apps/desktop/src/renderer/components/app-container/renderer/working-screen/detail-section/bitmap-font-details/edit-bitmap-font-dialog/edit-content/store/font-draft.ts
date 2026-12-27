import { batch } from '@legendapp/state';

import type { FontDraft } from '../types';

import { packStyle } from './actions/packing-actions';
import {
  setCompositFont,
  setFontSizeRange,
  setOutputFontSize,
  setOutputLineHeight,
  setVariationSettings,
  styleStore$
} from './style-store';

export function readFontDraft(): FontDraft {
  return {
    ...styleStore$.outputFont.get(),
    sizeRange: [...styleStore$.outputFont.sizeRange.get()] as [number, number],
    variationSettings: { ...styleStore$.style.font.variationSettings.get() },
    dirty: false
  };
}

export function applyFontDraft(draft: FontDraft): void {
  batch(() => {
    setOutputFontSize(draft.size);
    setFontSizeRange(draft.sizeRange);
    setOutputLineHeight(draft.lineHeight);
    setCompositFont(draft.composit);
    setVariationSettings({ ...draft.variationSettings });
  });
  void packStyle();
}
