import { generateSavedFont } from '@bitmap-font/export/generate-saved-font';
import { expect, jest, test } from '@jest/globals';
import { AssetType } from '@manticore/project/types';
import { act, renderHook } from '@testing-library/react';

import { useGenerationContent } from '../use-generation-content';

jest.mock('../../../../../../../project-structure-context', () => ({
  useProjectStructure: () => ({ projectPath: '/project', childrenIdsByParentId: {}, contentById: {} })
}));
jest.mock('../../../bitmap-font-project', () => ({
  loadBitmapFontProject: async () => ({ data: new ArrayBuffer(1), fonts: [] })
}));
jest.mock('@bitmap-font/export/generate-saved-font', () => ({ generateSavedFont: jest.fn() }));

test('formats elapsed time and switches to determinate progress when generation reports work', async () => {
  const item = { id: 3, name: 'UI', parentId: 2, type: AssetType.BitmapFont, version: 0 } as const;
  const original = Object.getOwnPropertyDescriptor(window, 'manticore');
  Object.defineProperty(window, 'manticore', { configurable: true, value: { saveBitmapFontGeneration: jest.fn() } });
  jest.useFakeTimers();
  try {
    jest.mocked(generateSavedFont).mockImplementation(() => new Promise(() => {}));
    const { result, unmount } = renderHook(() => useGenerationContent(item, 1, jest.fn(), jest.fn()));
    expect(result.current).toMatchObject({ progressVariant: 'indeterminate', elapsedTime: '0:00' });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(65000);
    });
    const options = jest.mocked(generateSavedFont).mock.calls[0][3];
    act(() => options?.onProgress?.('Encoding', 1, 2));
    expect(result.current).toMatchObject({ progressVariant: 'determinate', elapsedTime: '1:05', progress: 45 });
    unmount();
    expect(options?.signal?.aborted).toBe(true);
  } finally {
    jest.useRealTimers();
    if (original) Object.defineProperty(window, 'manticore', original);
    else Reflect.deleteProperty(window, 'manticore');
  }
});
