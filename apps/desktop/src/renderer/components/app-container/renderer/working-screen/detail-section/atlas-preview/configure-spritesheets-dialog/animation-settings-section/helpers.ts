import { mapImages } from '../../../../../../map-images';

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
  animationOffsetX: animation?.offsetX ?? 0,
  animationOffsetY: animation?.offsetY ?? 0,
  fps: animation?.fps ?? 0,
  frameOffsetX: selectedFrame?.offsetX ?? 0,
  frameOffsetY: selectedFrame?.offsetY ?? 0,
  height: character?.height ?? 0,
  width: character?.width ?? 0
});

export const loadMaxFrameSize = async (projectPath: string, frames: readonly FrameData[], signal: AbortSignal) => {
  const load = window.manticore?.loadImageMetadata;
  if (!load || !frames.length) return;
  let width = 0;
  let height = 0;
  await mapImages(frames, async ({ spriteId }) => {
    signal.throwIfAborted();
    const metadata = await load(projectPath, spriteId);
    width = Math.max(width, metadata.sourceWidth);
    height = Math.max(height, metadata.sourceHeight);
  });
  return { height, width };
};
