import { useVirtualizer } from '@tanstack/react-virtual';

export const useVirtualRows = (options: Parameters<typeof useVirtualizer<HTMLDivElement, HTMLElement>>[0]) => {
  'use no memo';
  // TanStack mutates the virtualizer in place. Read measurements on each render.
  // eslint-disable-next-line react-hooks/incompatible-library -- This hook opts out of memoization above.
  const virtualizer = useVirtualizer(options);
  return {
    rows: virtualizer.getVirtualItems(),
    totalSize: virtualizer.getTotalSize(),
    scrollToIndex: virtualizer.scrollToIndex,
    scrollToOffset: virtualizer.scrollToOffset
  };
};
