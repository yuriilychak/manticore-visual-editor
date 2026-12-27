import type { FillData, GradientPaletteItem } from '@snowb/font-engine';
import { type Dispatch, useEffect, useMemo, useRef } from 'react';

import type { EffectAction } from './effects';
import { getPatternImage } from './store/style-setter-factory';

export function useFillFields(key: 'fill' | 'stroke', dispatch: Dispatch<EffectAction>) {
  const pending = useRef<HTMLImageElement | null>(null);
  const loaded = useRef<HTMLImageElement | null>(null);

  useEffect(
    () => () => {
      if (pending.current) URL.revokeObjectURL(pending.current.src);
      pending.current = null;
      if (loaded.current && loaded.current !== getPatternImage(key)) URL.revokeObjectURL(loaded.current.src);
      loaded.current = null;
    },
    [key]
  );

  return useMemo(() => {
    const change = (update: (value: FillData) => Partial<FillData>) => dispatch({ type: 'changeFill', key, update });
    const onPatternImageChange = (buffer: ArrayBuffer) => {
      if (pending.current) URL.revokeObjectURL(pending.current.src);
      const image = new Image();
      pending.current = image;
      const src = URL.createObjectURL(new Blob([buffer]));
      image.onload = () => {
        if (pending.current !== image) return;
        pending.current = null;
        if (loaded.current && loaded.current !== getPatternImage(key)) URL.revokeObjectURL(loaded.current.src);
        loaded.current = image;
        image.onload = image.onerror = null;
        dispatch({
          type: 'changeFill',
          key,
          image,
          update: ({ patternTexture }) => ({ patternTexture: { ...patternTexture, buffer, src } })
        });
      };
      image.onerror = () => {
        if (pending.current !== image) return;
        pending.current = null;
        URL.revokeObjectURL(src);
        console.error('Could not load pattern image', key);
      };
      image.src = src;
    };
    return {
      onTypeChange: (type: FillData['type']) => change(() => ({ type })),
      onColorChange: (color: string) => change(() => ({ color })),
      onGradientTypeChange: (type: number) => change(({ gradient }) => ({ gradient: { ...gradient, type } })),
      onGradientAngleChange: (angle: number) => change(({ gradient }) => ({ gradient: { ...gradient, angle } })),
      onGradientPaletteUpdate: (palette: GradientPaletteItem[]) =>
        change(({ gradient }) => ({ gradient: { ...gradient, palette } })),
      onGradientColorAdd: (offset: number, color: string) =>
        change(({ gradient }) => {
          const id = Math.max(0, ...gradient.palette.map((stop) => stop.id)) + 1;
          return { gradient: { ...gradient, palette: [...gradient.palette, { offset, color, id }] } };
        }),
      onPatternImageChange,
      onPatternRepetitionChange: (repetition: FillData['patternTexture']['repetition']) =>
        change(({ patternTexture }) => ({ patternTexture: { ...patternTexture, repetition } })),
      onPatternScaleChange: (scale: number) =>
        change(({ patternTexture }) => ({ patternTexture: { ...patternTexture, scale } }))
    };
  }, [key, dispatch]);
}
