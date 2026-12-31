import { expect, jest, test } from '@jest/globals';
import { act, renderHook } from '@testing-library/react';
import type { PointerEvent } from 'react';

import { useMeshEditorDialog } from '../image-details/mesh-editor-dialog/use-mesh-editor-dialog';

jest.mock('delaunay-triangulation', () => ({}));
jest.mock('ray-casting', () => ({}));
jest.mock('../image-details/polygon-editor-dialog/helpers', () => ({
  getPointIndexAt: () => 0,
  toPoint: (_canvas: unknown, _bitmap: unknown, _zoom: number, event: PointerEvent) => ({
    point: { x: event.clientX, y: 0 },
    scale: 1
  })
}));

test('coalesces drag events, flushes the final point on release and records one undo step', () => {
  const callbacks: FrameRequestCallback[] = [];
  const raf = jest.spyOn(window, 'requestAnimationFrame').mockImplementation((run) => callbacks.push(run));
  const cancel = jest.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);
  const event = (clientX: number) =>
    ({ clientX, currentTarget: { setPointerCapture: jest.fn() } }) as unknown as PointerEvent<HTMLCanvasElement>;
  try {
    const { result } = renderHook(() =>
      useMeshEditorDialog({
        format: 'png',
        image: new ArrayBuffer(0),
        open: false,
        onSubmit: async () => undefined,
        maxPointCount: 32,
        onClose: jest.fn(),
        meshes: [
          {
            points: new Int16Array([0, 0, 32, 0, 32, 32]),
            triangles: new Uint8Array([0, 1, 2]),
            meshPoints: new Int16Array(),
            meshTriangles: new Uint8Array()
          }
        ]
      })
    );
    act(() => {
      result.current.handlePointerDown(event(0));
      result.current.handlePointerMove(event(1));
      result.current.handlePointerMove(event(2));
    });
    expect(raf).toHaveBeenCalledTimes(1);
    expect(result.current.boundary[0].x).toBe(0);
    act(() => callbacks[0](10));
    expect(result.current.boundary[0].x).toBe(2);
    act(() => {
      result.current.handlePointerMove(event(3));
      result.current.handlePointerUp();
    });
    expect(result.current.boundary[0].x).toBe(3);
    expect(cancel).toHaveBeenCalledWith(2);
    act(() => result.current.undo());
    expect(result.current.boundary[0].x).toBe(0);
  } finally {
    raf.mockRestore();
    cancel.mockRestore();
  }
});
