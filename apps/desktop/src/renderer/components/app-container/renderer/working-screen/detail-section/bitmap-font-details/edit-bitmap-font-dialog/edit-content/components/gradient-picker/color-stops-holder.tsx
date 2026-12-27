import { type FC, type MouseEventHandler, useEffect, useState } from 'react';

import Box from '@mui/material/Box';
import type { SxProps, Theme } from '@mui/material/styles';

import Palette from '../palette';

import ColorStop from './color-stop';

export interface AddPaletteItem {
  offset: number;
  color: string;
}

export interface PaletteItem extends AddPaletteItem {
  id: number;
}

interface ColorStopsHolderProps {
  sx?: SxProps<Theme>;
  palette: PaletteItem[];
  activeId?: number;
  onAdd(offset: number): void;
  onUpdate(paletteItem: Partial<AddPaletteItem>, isDelete?: boolean): void;
  onSelect(id?: number): void;
}

type DragStart = { x: number; y: number; offset: number; width: number };

const clampOffset = (offset: number) => Math.min(1, Math.max(0, offset));

const ColorStopsHolder: FC<ColorStopsHolderProps> = ({ sx, palette, activeId, onAdd, onUpdate, onSelect }) => {
  const [start, setStart] = useState<DragStart | null>(null);

  const handleMouseDown: MouseEventHandler<HTMLDivElement> = (event) => {
    if (event.button !== 0) return;
    const { left, width } = event.currentTarget.getBoundingClientRect();
    if (!width) return;
    event.preventDefault();
    const handle = (event.target as Element).closest('[data-stop-id]');
    const stop = handle && palette.find((item) => item.id === Number(handle.getAttribute('data-stop-id')));
    const offset = stop?.offset ?? clampOffset((event.clientX - left) / width);
    if (stop) onSelect(stop.id);
    else onAdd(offset);
    setStart({ x: event.clientX, y: event.clientY, offset, width });
  };

  useEffect(() => {
    if (!start) return;
    const finish = () => setStart(null);
    const move = (event: MouseEvent) => {
      if (event.buttons !== 1) return finish();
      const stop = palette.find((item) => item.id === activeId);
      if (!stop) return;
      if (Math.abs(event.clientY - start.y) > 50) {
        onUpdate(stop, true);
        finish();
        return;
      }
      onUpdate({ offset: clampOffset(start.offset + (event.clientX - start.x) / start.width) });
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', finish);
    return () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', finish);
    };
  }, [activeId, onUpdate, palette, start]);

  return (
    <Box aria-hidden sx={{ width: '100%', cursor: 'crosshair', ...sx }} onMouseDown={handleMouseDown}>
      <Palette palette={palette} height="35px" />
      <Box sx={{ height: '17px', position: 'relative' }}>
        {palette.map((item) => (
          <ColorStop
            key={item.id}
            id={item.id}
            left={`${item.offset * 100}%`}
            color={item.color}
            isActive={item.id === activeId}
          />
        ))}
      </Box>
    </Box>
  );
};

export default ColorStopsHolder;
