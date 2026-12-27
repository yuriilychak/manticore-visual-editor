import { type Dispatch, useMemo } from 'react';

import type { EffectAction, Effects } from './effects';
import { applyEffect } from './store/effect-drafts';
import { useFillFields } from './use-fill-fields';

type DispatchEffect = Dispatch<EffectAction>;

function sectionProps(draft: Effects[keyof Effects], dispatch: DispatchEffect) {
  const { key, enabled, dirty, expanded } = draft;
  return {
    section: key,
    enabled,
    expanded,
    applyDisabled: !dirty,
    onExpand: (expanded: boolean) => dispatch({ type: 'expandEffect', key, expanded }),
    onToggle: key === 'fill' ? undefined : () => dispatch({ type: 'enableEffect', key, enabled: !enabled }),
    onApply: () => applyEffect(draft, dispatch)
  };
}

function useShadowConfig(draft: Effects['shadow' | 'innerShadow'] | undefined, dispatch: DispatchEffect) {
  return useMemo(() => {
    if (!draft) return null;
    const { key, value } = draft;
    const onChange = <K extends keyof typeof value>(next: (typeof value)[K], id: K) =>
      dispatch({ type: 'changeShadow', key, patch: { [id]: next } });
    return {
      controls: sectionProps(draft, dispatch),
      value,
      onChange,
      onColorChange: (color: string) => onChange(color, 'color')
    };
  }, [draft, dispatch]);
}

export function useEffectConfigs(effects: Effects | null, dispatch: DispatchEffect) {
  const fillFields = useFillFields('fill', dispatch);
  const strokeFields = useFillFields('stroke', dispatch);
  const fillDraft = effects?.fill;
  const strokeDraft = effects?.stroke;
  const fill = useMemo(
    () =>
      fillDraft && {
        controls: sectionProps(fillDraft, dispatch),
        value: fillDraft.value,
        fields: fillFields
      },
    [fillDraft, dispatch, fillFields]
  );
  const stroke = useMemo(() => {
    if (!strokeDraft) return null;
    const { value } = strokeDraft;
    return {
      controls: sectionProps(strokeDraft, dispatch),
      value,
      fields: strokeFields,
      onChange: <K extends 'width' | 'scaleWithFont' | 'lineCap' | 'lineJoin'>(next: (typeof value)[K], id: K) =>
        dispatch({ type: 'changeStroke', patch: { [id]: next } })
    };
  }, [strokeDraft, dispatch, strokeFields]);
  const shadow = useShadowConfig(effects?.shadow, dispatch);
  const innerShadow = useShadowConfig(effects?.innerShadow, dispatch);

  return useMemo(
    () => (fill && stroke && shadow && innerShadow ? { fill, stroke, shadow, innerShadow } : null),
    [fill, stroke, shadow, innerShadow]
  );
}

export type EffectConfigs = NonNullable<ReturnType<typeof useEffectConfigs>>;
