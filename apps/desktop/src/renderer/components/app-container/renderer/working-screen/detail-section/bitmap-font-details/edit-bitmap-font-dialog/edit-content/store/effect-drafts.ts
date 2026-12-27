import { batch } from '@legendapp/state';
import type { FillData } from '@snowb/font-engine';
import type { Dispatch } from 'react';

import type { EffectAction, Effects } from '../effects';

import { setPatternResource } from './style-setter-factory';
import { styleStore$ } from './style-store';

function cloneFill<T extends FillData>(fill: T): T {
  return {
    ...fill,
    gradient: {
      ...fill.gradient,
      // Glyph rendering requires stops in offset order, even after a drag crosses another stop.
      palette: fill.gradient.palette.map((item) => ({ ...item })).sort((a, b) => a.offset - b.offset)
    },
    patternTexture: { ...fill.patternTexture, buffer: fill.patternTexture.buffer.slice(0) }
  };
}

export function readEffects(): Effects {
  const style = styleStore$.style.get();
  return {
    fill: { key: 'fill', value: cloneFill(style.fill), enabled: true, expanded: true, dirty: false },
    stroke: {
      key: 'stroke',
      value: cloneFill(style.stroke),
      enabled: style.useStroke,
      expanded: style.useStroke,
      dirty: false
    },
    shadow: {
      key: 'shadow',
      value: { ...style.shadow },
      enabled: style.useShadow,
      expanded: style.useShadow,
      dirty: false
    },
    innerShadow: {
      key: 'innerShadow',
      value: { ...style.innerShadow },
      enabled: style.useInnerShadow,
      expanded: style.useInnerShadow,
      dirty: false
    }
  };
}

export function applyEffect(draft: Effects[keyof Effects], dispatch: Dispatch<EffectAction>) {
  if (!draft.dirty) return;
  const { key } = draft;
  const style = styleStore$.style;
  batch(() => {
    if (key === 'fill' || key === 'stroke') {
      const oldSrc = style[key].patternTexture.src.get();
      if (draft.image && draft.value.patternTexture.src !== oldSrc) {
        if (oldSrc) URL.revokeObjectURL(oldSrc);
        setPatternResource(key, draft.image);
      }
      if (key === 'stroke') {
        style.stroke.set(cloneFill(draft.value));
        style.useStroke.set(draft.enabled);
      } else style.fill.set(cloneFill(draft.value));
    } else if (key === 'shadow') {
      style.shadow.set({ ...draft.value });
      style.useShadow.set(draft.enabled);
    } else {
      style.innerShadow.set({ ...draft.value });
      style.useInnerShadow.set(draft.enabled);
    }
  });
  dispatch({ type: 'applyEffect', key });
}
