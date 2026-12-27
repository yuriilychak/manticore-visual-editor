import type { FillData, ShadowData, StrokeData } from '@snowb/font-engine';

type Draft<K, T> = { key: K; value: T; enabled: boolean; expanded: boolean; dirty: boolean; image?: HTMLImageElement };
export type Effects = {
  fill: Draft<'fill', FillData>;
  stroke: Draft<'stroke', StrokeData>;
  shadow: Draft<'shadow', ShadowData>;
  innerShadow: Draft<'innerShadow', ShadowData>;
};

export type EffectAction =
  | {
      type: 'changeFill';
      key: 'fill' | 'stroke';
      update: (value: FillData) => Partial<FillData>;
      image?: HTMLImageElement;
    }
  | { type: 'changeStroke'; patch: Partial<StrokeData> }
  | { type: 'changeShadow'; key: 'shadow' | 'innerShadow'; patch: Partial<ShadowData> }
  | { type: 'enableEffect'; key: Exclude<keyof Effects, 'fill'>; enabled: boolean }
  | { type: 'expandEffect'; key: keyof Effects; expanded: boolean }
  | { type: 'applyEffect'; key: keyof Effects };

export function updateEffects(effects: Effects, action: EffectAction): Effects {
  switch (action.type) {
    case 'changeStroke':
      return {
        ...effects,
        stroke: { ...effects.stroke, dirty: true, value: { ...effects.stroke.value, ...action.patch } }
      };
    case 'changeShadow':
    case 'changeFill': {
      const draft = effects[action.key];
      const patch = action.type === 'changeFill' ? action.update(effects[action.key].value) : action.patch;
      const image = action.type === 'changeFill' && action.image ? action.image : draft.image;
      return { ...effects, [action.key]: { ...draft, dirty: true, image, value: { ...draft.value, ...patch } } };
    }
    case 'expandEffect':
      return { ...effects, [action.key]: { ...effects[action.key], expanded: action.expanded } };
    case 'enableEffect':
      return {
        ...effects,
        [action.key]: { ...effects[action.key], enabled: action.enabled, expanded: action.enabled, dirty: true }
      };
    case 'applyEffect':
      return { ...effects, [action.key]: { ...effects[action.key], dirty: false } };
  }
}
