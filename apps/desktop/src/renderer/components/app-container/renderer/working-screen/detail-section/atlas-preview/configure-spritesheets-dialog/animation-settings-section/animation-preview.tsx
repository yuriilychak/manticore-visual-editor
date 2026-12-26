import { type ProjectContent } from '@manticore/project/types';
import { memo, useEffect, useState } from 'react';

import { Box } from '@mui/material';

import { AssetType } from '../../../../../../../../../types';

import { SPRITE_PREVIEW_SIZE } from '../constants';
import { loadPreviewUrl } from '../helpers';
import type { FrameData } from '../types';

import { ANIMATION_PREVIEW_SX } from './constants';
import { type InputValues, loadMaxFrameSize } from './helpers';

type AnimationPreviewProps = {
  animationId?: number;
  contentById: Readonly<Record<number, ProjectContent>>;
  frames: readonly FrameData[];
  inputValues: InputValues;
  onFrameSizesLoad: (width: number, height: number) => void;
  playing: boolean;
  projectPath: string;
  selectedSpriteIds: ReadonlySet<number>;
};

const AnimationPreview = ({
  animationId,
  contentById,
  frames,
  inputValues,
  onFrameSizesLoad,
  playing,
  projectPath,
  selectedSpriteIds
}: AnimationPreviewProps) => {
  const [previewFrameIndex, setPreviewFrameIndex] = useState(0);
  const [previewUrl, setPreviewUrl] = useState('');
  const selectedFrameIndex = frames.findIndex((frame) => selectedSpriteIds.has(frame.spriteId));
  const previewFrame = frames[previewFrameIndex] ?? frames[0];
  const previewImage = previewFrame ? contentById[previewFrame.spriteId] : undefined;
  const { animationOffsetX, animationOffsetY, fps, height: characterHeight, width: characterWidth } = inputValues;
  const previewScale = characterWidth && characterHeight ? SPRITE_PREVIEW_SIZE / Math.max(characterWidth, characterHeight) : 1;
  const previewOffsetX = animationOffsetX + (previewFrame?.offsetX ?? 0);
  const previewOffsetY = animationOffsetY + (previewFrame?.offsetY ?? 0);
  useEffect(() => {
    setPreviewFrameIndex(0);
  }, [animationId]);
  useEffect(() => {
    if (selectedFrameIndex < 0) return;
    setPreviewFrameIndex(selectedFrameIndex);
  }, [selectedFrameIndex]);
  useEffect(() => {
    if (!playing || frames.length < 2 || !fps) return;
    const interval = window.setInterval(
      () => setPreviewFrameIndex((current) => (current + 1) % frames.length),
      1000 / fps
    );
    return () => window.clearInterval(interval);
  }, [fps, frames.length, playing]);
  useEffect(() => {
    if (!previewImage || previewImage.type !== AssetType.Image) {
      setPreviewUrl('');
      return;
    }
    const state = { active: true };
    void loadPreviewUrl(projectPath, previewImage.id)
      .then((url) => {
        if (state.active) setPreviewUrl(url);
      })
      .catch(() => {
        if (state.active) setPreviewUrl('');
      });
    return () => {
      state.active = false;
    };
  }, [previewImage, projectPath]);
  useEffect(() => {
    const state = { active: true };
    void loadMaxFrameSize(projectPath, frames)
      .then((size) => {
        if (state.active && size) onFrameSizesLoad(size.width, size.height);
      })
      .catch(() => undefined);
    return () => {
      state.active = false;
    };
  }, [frames, onFrameSizesLoad, projectPath]);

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
