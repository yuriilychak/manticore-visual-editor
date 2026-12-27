import type { CanvasSource } from '@bitmap-font/store/types';
import { type FC, memo, type MouseEvent as ReactMouseEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ClickAwayListener from '@mui/material/ClickAwayListener';
import MenuItem from '@mui/material/MenuItem';
import MenuList from '@mui/material/MenuList';
import Paper from '@mui/material/Paper';
import Popper from '@mui/material/Popper';

import PackSizeBar from './pack-view/pack-size-bar';
import type { Controls } from './reducer';

const SCALE_PRESETS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 5, 10];

const ControllerBar: FC<Controls & { atlas: CanvasSource | null; scale: number; isDarkBg: boolean }> = ({
  atlas,
  scale,
  isDarkBg,
  dispatch
}) => {
  const { t } = useTranslation();
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const handleToggle = (event: ReactMouseEvent<HTMLButtonElement>) => setAnchor(anchor ? null : event.currentTarget);
  const handleClose = (event: MouseEvent | TouchEvent) => {
    if (!anchor?.contains(event.target as Node)) setAnchor(null);
  };

  const toggleBackground = () => dispatch({ type: 'toggle-background' });
  const handleSelect = (event: ReactMouseEvent<HTMLLIElement>) => {
    const scale = Number(event.currentTarget.dataset.scale);
    dispatch({ type: 'scale', canvas: 'atlas', scale });
    setAnchor(null);
  };

  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        width: '100%',
        gap: 1,
        px: 1,
        py: 0.5,
        bgcolor: 'background.paper'
      }}
    >
      <PackSizeBar atlas={atlas} />
      <Button size="small" onClick={handleToggle} sx={{ color: 'text.primary', ml: 'auto' }}>
        {`${Math.round(scale * 1000) / 10}%`}
      </Button>
      <Box
        component="button"
        type="button"
        aria-label={t('bitmapFont.toggleBackground')}
        title={t('bitmapFont.toggleBackground')}
        onClick={toggleBackground}
        sx={{
          width: 24,
          height: 24,
          flex: '0 0 auto',
          borderRadius: '50%',
          border: '2px solid rgba(133, 133, 133, 0.7)',
          cursor: 'pointer',
          backgroundColor: isDarkBg ? '#272727' : '#ececec'
        }}
      />
      <Popper open={Boolean(anchor)} anchorEl={anchor} placement="top-end">
        <Paper>
          <ClickAwayListener onClickAway={handleClose}>
            <MenuList>
              {SCALE_PRESETS.map((n) => (
                <MenuItem key={n} data-scale={n} onClick={handleSelect}>
                  {`${n * 100}%`}
                </MenuItem>
              ))}
            </MenuList>
          </ClickAwayListener>
        </Paper>
      </Popper>
    </Box>
  );
};

export default memo(ControllerBar);
