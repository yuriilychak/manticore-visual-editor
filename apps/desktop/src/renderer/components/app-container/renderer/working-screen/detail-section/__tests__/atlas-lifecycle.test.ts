import { afterEach, expect, jest, test } from '@jest/globals';
import { act, renderHook, waitFor } from '@testing-library/react';

import { useConfigureSpritesheetsDialogContent } from '../atlas-preview/configure-spritesheets-dialog/use-configure-spritesheets-dialog-content';
import { useAtlasPreview } from '../atlas-preview/use-atlas-preview';

jest.mock('../atlas-preview/atlas-preview-builder', () => ({}));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('../../../../project-structure-context', () => ({
  useProjectContent: () => ({ projectPath: '/project', childrenIdsByParentId: {}, contentById: {} })
}));

const original = Object.getOwnPropertyDescriptor(window, 'manticore');
afterEach(() => {
  if (original) Object.defineProperty(window, 'manticore', original);
  else Reflect.deleteProperty(window, 'manticore');
});

test('rejects saves after spritesheet loading fails', async () => {
  const saveSpritesheets = jest.fn();
  Object.defineProperty(window, 'manticore', {
    configurable: true,
    value: {
      loadSpritesheets: async () => {
        throw new Error('read failed');
      },
      saveSpritesheets
    }
  });
  const { result } = renderHook(() => useConfigureSpritesheetsDialogContent({ atlasId: 2, onClose: jest.fn() }));
  await waitFor(() => expect(result.current.failure).toBe('load'));
  expect(result.current.canSave).toBe(false);
  await act(() => result.current.saveSpritesheets());
  expect(saveSpritesheets).not.toHaveBeenCalled();
});

test('drops out-of-order atlas responses and revokes the active preview on unmount', async () => {
  const pending = new Map<number, (value: unknown) => void>();
  const create = jest.fn(() => 'blob:current');
  const revoke = jest.fn();
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: create });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revoke });
  Object.defineProperty(window, 'manticore', {
    configurable: true,
    value: { loadTextureAtlas: (_path: string, id: number) => new Promise((resolve) => pending.set(id, resolve)) }
  });
  const { rerender, result, unmount } = renderHook((id) => useAtlasPreview([id]), { initialProps: 2 });
  rerender(3);
  await act(async () => pending.get(3)!({ image: new ArrayBuffer(1), quad: {} }));
  await act(async () => pending.get(2)!({ image: new ArrayBuffer(1), quad: {} }));
  expect(result.current.preview?.atlasId).toBe(3);
  expect(create).toHaveBeenCalledTimes(1);
  unmount();
  expect(revoke).toHaveBeenCalledWith('blob:current');
});
