import { useCallback, useRef } from 'react';

import { useVirtualRows } from '../../../../../use-virtual-rows';

const estimateSize = () => 36;

export const useSpriteRows = (count: number) => {
  const listRef = useRef<HTMLDivElement>(null);
  const getScrollElement = useCallback(() => listRef.current, []);
  const { rows, totalSize } = useVirtualRows({ count, estimateSize, getScrollElement, overscan: 5 });
  return { listRef, rows, totalSize };
};
