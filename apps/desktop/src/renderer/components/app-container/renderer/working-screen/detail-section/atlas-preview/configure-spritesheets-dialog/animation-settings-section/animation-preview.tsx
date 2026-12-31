import { type ProjectContent } from '@manticore/project/types';
import { memo, useEffect, useRef, useState } from 'react';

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
  const position = useRef(Math.max(0, selectedFrameIndex));
  const [loaded, setLoaded] = useState<{ image: ProjectContent; index: number; path: string; url: string }>();
  const previewFrame = loaded && frames[loaded.index];
  const previewImage = previewFrame && contentById[previewFrame.spriteId];
  const { animationOffsetX, animationOffsetY, fps, height: characterHeight, width: characterWidth } = inputValues;
  const previewScale =
    characterWidth && characterHeight ? SPRITE_PREVIEW_SIZE / Math.max(characterWidth, characterHeight) : 1;
  const previewOffsetX = animationOffsetX + (previewFrame?.offsetX ?? 0);
  const previewOffsetY = animationOffsetY + (previewFrame?.offsetY ?? 0);
  const previewUrl = loaded && loaded.image === previewImage && loaded.path === projectPath ? loaded.url : '';
  useEffect(() => {
    if (!frames.length) return;
    let active = true;
    let frameRequest = 0;
    let loading = false;
    let lastTime = performance.now();
    const cache = new Map<number, Promise<string>>();
    const release = (url: string) => URL.revokeObjectURL(url);
    const getUrl = (id: number) => {
      const existing = cache.get(id);
      if (existing) return existing;
      const url = loadPreviewUrl(projectPath, id);
      cache.set(id, url);
      if (cache.size > 16) {
        const oldest = cache.keys().next().value!;
        void cache.get(oldest)?.then(release, () => undefined);
        cache.delete(oldest);
      }
      return url;
    };
    const show = (index: number) => {
      position.current = index;
      const image = contentById[frames[index].spriteId];
      if (image?.type !== AssetType.Image) {
        setLoaded(undefined);
        return;
      }
      loading = true;
      void getUrl(image.id)
        .then((url) => {
          if (active && position.current === index) setLoaded({ image, index, path: projectPath, url });
        })
        .catch(() => {
          if (active && position.current === index) setLoaded(undefined);
        })
        .finally(() => {
          loading = false;
        });
      if (playing) {
        const next = contentById[frames[(index + 1) % frames.length].spriteId];
        if (next?.type === AssetType.Image) void getUrl(next.id).catch(() => undefined);
      }
    };
    show(position.current % frames.length);
    const tick = (now: number) => {
      const elapsedFrames = Math.floor(((now - lastTime) * fps) / 1000);
      if (!loading && elapsedFrames > 0) {
        lastTime += (elapsedFrames * 1000) / fps;
        show((position.current + elapsedFrames) % frames.length);
      }
      frameRequest = requestAnimationFrame(tick);
    };
    if (playing && frames.length > 1 && fps > 0) frameRequest = requestAnimationFrame(tick);
    return () => {
      active = false;
      if (frameRequest) cancelAnimationFrame(frameRequest);
      cache.forEach((url) => void url.then(release, () => undefined));
    };
  }, [contentById, fps, frames, playing, projectPath]);

  return (
    <Box sx={ANIMATION_PREVIEW_SX.root}>
      {characterWidth > 0 && characterHeight > 0 && (
        <Box
          sx={[
            ANIMATION_PREVIEW_SX.characterRoot,
            { height: characterHeight, transform: `scale(${previewScale})`, width: characterWidth }
          ]}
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
