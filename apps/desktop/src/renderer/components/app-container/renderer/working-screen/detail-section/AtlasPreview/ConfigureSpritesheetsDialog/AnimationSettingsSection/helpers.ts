import { loadPreviewUrl } from '../helpers';
import type { AnimationData, CharacterData, FrameData } from '../types';

export type InputValues = {
  animationOffsetX: number;
  animationOffsetY: number;
  fps: number;
  frameOffsetX: number;
  frameOffsetY: number;
  height: number;
  width: number;
};

export const getInputValues = (
  animation?: AnimationData,
  character?: CharacterData,
  selectedFrame?: FrameData
): InputValues => ({
  animationOffsetX: animation?.offsetX ?? 0, animationOffsetY: animation?.offsetY ?? 0, fps: animation?.fps ?? 0,
  frameOffsetX: selectedFrame?.offsetX ?? 0, frameOffsetY: selectedFrame?.offsetY ?? 0,
  height: character?.height ?? 0,
  width: character?.width ?? 0
});

export const loadMaxFrameSize = async (projectPath: string, frames: readonly FrameData[]) => {
  const sizes = await Promise.all(
    frames.map(async (frame) => {
      const url = await loadPreviewUrl(projectPath, frame.spriteId);
      const image = new Image();
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error('Could not load sprite dimensions.'));
        image.src = url;
      });
      return { height: image.naturalHeight, width: image.naturalWidth };
    })
  );
  return sizes.length
    ? { height: Math.max(...sizes.map(({ height }) => height)), width: Math.max(...sizes.map(({ width }) => width)) }
    : undefined;
};
