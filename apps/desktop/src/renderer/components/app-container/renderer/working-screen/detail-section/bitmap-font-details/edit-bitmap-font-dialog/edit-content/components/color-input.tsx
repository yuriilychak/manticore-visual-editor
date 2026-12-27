import { SWATCH_CHECKERBOARD } from '@bitmap-font/checkerboard';
import type { FieldProps } from '@bitmap-font/types';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import Box from '@mui/material/Box';
import ClickAwayListener from '@mui/material/ClickAwayListener';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';

import WrappedSketchPicker from './wrapped-sketch-picker';

type ColorInputProps<Id extends string> = FieldProps<string, Id> & { showLabel?: boolean };

const ColorInput = <Id extends string>({ id, value, onChange, showLabel }: ColorInputProps<Id>) => {
  const { t } = useTranslation();
  const title = t(`bitmapFont.${id}`);
  const swatch = useRef<HTMLDivElement>(null);
  const [anchorEl, setAnchorEl] = useState<HTMLDivElement | null>(null);

  return (
    <>
      {showLabel && <Typography variant="body2">{title}</Typography>}
      <ClickAwayListener mouseEvent="onMouseDown" onClickAway={() => setAnchorEl(null)}>
        <Box ref={swatch} sx={{ flex: '0 0 auto', display: 'flex', width: 'fit-content', ...SWATCH_CHECKERBOARD }}>
          <Tooltip title={title}>
            <Box
              component="button"
              type="button"
              aria-label={title}
              aria-expanded={Boolean(anchorEl)}
              sx={{
                cursor: 'pointer',
                p: 0,
                width: '46px',
                height: '24px',
                border: '5px solid',
                borderColor: 'primary.main',
                backgroundColor: value
              }}
              onClick={() => setAnchorEl(anchorEl ? null : swatch.current)}
            />
          </Tooltip>
          <WrappedSketchPicker
            open={Boolean(anchorEl)}
            anchorEl={anchorEl}
            color={value || '#000000'}
            onChange={(color) => onChange(color, id)}
          />
        </Box>
      </ClickAwayListener>
    </>
  );
};

export default ColorInput;
