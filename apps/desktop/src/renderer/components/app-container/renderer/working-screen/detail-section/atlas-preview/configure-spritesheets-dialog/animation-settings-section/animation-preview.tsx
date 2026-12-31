import { type ProjectContent } from '@manticore/project/types';
import { memo, useEffect, useState } from 'react';

import { Box } from '@mui/material';

import { AssetType } from '../../../../../../../../../types';

import { SPRITE_PREVIEW_SIZE } from '../constants';
import { loadPreviewUrl } from '../helpers';
import type { FrameData } from '../types';

import { ANIMATION_PREVIEW_SX } from './constants';
import type { InputValues } from './helpers';

type AnimationPreviewProps = {
  contentById: Readonly<Record<number, ProjectContent>>;
  frames: readonly FrameData[];
  inputValues: InputValues;
  playing: boolean;
  projectPath: string;
  selectedFrameIndex: number;
};

const AnimationPreview = ({
  contentById,
  frames,
  inputValues,
  playing,
  projectPath,
  selectedFrameIndex
}: AnimationPreviewProps) => {
  const [previewFrameIndex, setPreviewFrameIndex] = useState(Math.max(0, selectedFrameIndex));
  const [loaded, setLoaded] = useState<{ id: number; projectPath: string; url: string }>();
  const previewFrame = frames[previewFrameIndex] ?? frames[0];
  const previewImage = previewFrame ? contentById[previewFrame.spriteId] : undefined;
  const { animationOffsetX, animationOffsetY, fps, height: characterHeight, width: characterWidth } = inputValues;
  const previewScale = characterWidth && characterHeight ? SPRITE_PREVIEW_SIZE / Math.max(characterWidth, characterHeight) : 1;
  const previewOffsetX = animationOffsetX + (previewFrame?.offsetX ?? 0);
  const previewOffsetY = animationOffsetY + (previewFrame?.offsetY ?? 0);
  const previewUrl = previewImage?.type === AssetType.Image && loaded?.projectPath === projectPath && loaded.id === previewImage.id
    ? loaded.url
    : '';
  useEffect(() => {
    if (!playing || frames.length < 2 || !fps) return;
    const interval = window.setInterval(
      () => setPreviewFrameIndex((current) => (current + 1) % frames.length),
      1000 / fps
    );
    return () => window.clearInterval(interval);
  }, [fps, frames.length, playing]);
  useEffect(() => {
    if (!previewImage || previewImage.type !== AssetType.Image) return;
    const state = { active: true };
    void loadPreviewUrl(projectPath, previewImage.id)
      .then((url) => {
        if (state.active) setLoaded({ id: previewImage.id, projectPath, url });
      })
      .catch(() => {
        if (state.active) setLoaded(undefined);
      });
    return () => {
      state.active = false;
    };
  }, [previewImage, projectPath]);

  return (
    <Box sx={ANIMATION_PREVIEW_SX.root}>
      {characterWidth > 0 && characterHeight > 0 && (
        <Box
          sx={[ANIMATION_PREVIEW_SX.characterRoot, { height: characterHeight, transform: `scale(${previewScale})`, width: characterWidth }]}
        >
          {previewUrl && previewFrame && (
            <Box
              alt={previewImage?.name ?? ''}
              component="img"
              src={previewUrl}
              sx={[ANIMATION_PREVIEW_SX.spriteImage, { left: previewOffsetX, top: previewOffsetY }]}
            />
          )}
        </Box>
      )}
    </Box>
  );
};

export default memo(AnimationPreview);
