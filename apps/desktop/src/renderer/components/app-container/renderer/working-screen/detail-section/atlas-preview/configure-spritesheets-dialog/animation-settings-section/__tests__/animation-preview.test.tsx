import { expect, jest, test } from '@jest/globals';
import type { ProjectContent } from '@manticore/project/types';
import { act, render, screen } from '@testing-library/react';

import { AssetType } from '../../../../../../../../../../types';

import AnimationPreview from '../animation-preview';
import { getInputValues } from '../helpers';

jest.mock('../../helpers', () => ({
  loadPreviewUrl: async (project: string, id: number) => `${project}/${id}.png`
}));

test('starts at the selected frame and clears its image when the sprite disappears', async () => {
  const revoke = jest.fn();
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revoke });
  const contentById: Record<number, ProjectContent> = {
    7: { data: null, id: 7, name: 'Idle', parentId: 2, type: AssetType.Image, version: 0 },
    8: { data: null, id: 8, name: 'Run', parentId: 2, type: AssetType.Image, version: 0 }
  };
  const props = {
    contentById,
    frames: [
      { id: 1, offsetX: 0, offsetY: 0, spriteId: 7 },
      { id: 2, offsetX: 0, offsetY: 0, spriteId: 8 }
    ],
    inputValues: { ...getInputValues(), height: 32, width: 32 },
    playing: false,
    projectPath: '/project',
    selectedFrameIndex: 1
  };
  const { rerender } = render(<AnimationPreview {...props} />);
  expect(await screen.findByRole('img', { name: 'Run' })).toHaveAttribute('src', '/project/8.png');

  rerender(<AnimationPreview {...props} contentById={{}} />);
  expect(screen.queryByRole('img')).not.toBeInTheDocument();
  await Promise.resolve();
  expect(revoke).toHaveBeenCalledWith('/project/8.png');
});

test('advances by elapsed playback time and cancels the next frame on unmount', async () => {
  const callbacks: FrameRequestCallback[] = [];
  const raf = jest.spyOn(window, 'requestAnimationFrame').mockImplementation((run) => callbacks.push(run));
  const cancel = jest.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);
  const clock = jest.spyOn(performance, 'now').mockReturnValue(0);
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: jest.fn() });
  try {
    const frames = [7, 8, 9].map((spriteId, id) => ({ id, spriteId, offsetX: 0, offsetY: 0 }));
    const contentById = Object.fromEntries(
      frames.map(({ spriteId }) => [
        spriteId,
        {
          data: null,
          id: spriteId,
          name: String(spriteId),
          parentId: 2,
          type: AssetType.Image,
          version: 0
        } as const
      ])
    );
    const { unmount } = render(
      <AnimationPreview
        frames={frames}
        contentById={contentById}
        inputValues={{ ...getInputValues(), width: 32, height: 32, fps: 10 }}
        selectedFrameIndex={0}
        playing
        projectPath="/project"
      />
    );
    await act(async () => {});
    expect(screen.getByRole('img', { name: '7' })).toBeInTheDocument();
    await act(async () => callbacks[0](205));
    expect(screen.getByRole('img', { name: '9' })).toBeInTheDocument();
    unmount();
    expect(cancel).toHaveBeenCalledWith(2);
  } finally {
    clock.mockRestore();
    raf.mockRestore();
    cancel.mockRestore();
  }
});
