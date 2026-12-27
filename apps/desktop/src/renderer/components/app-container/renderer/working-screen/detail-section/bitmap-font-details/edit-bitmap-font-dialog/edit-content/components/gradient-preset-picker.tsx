import { GRADIENT_PRESETS } from '@bitmap-font/constants';
import type { GradientPaletteItem } from '@snowb/font-engine';
import type { FC, MouseEventHandler } from 'react';
import { useTranslation } from 'react-i18next';

import { Box, ButtonBase, Tooltip } from '@mui/material';

type Props = { onApply: (palette: GradientPaletteItem[]) => void };

const GradientPresetPicker: FC<Props> = ({ onApply }) => {
  const { t } = useTranslation();
  const handleApply: MouseEventHandler<HTMLButtonElement> = ({ currentTarget }) => {
    const { palette } = GRADIENT_PRESETS[Number(currentTarget.value)];
    const baseId = Date.now();
    onApply(palette.map((stop, index) => ({ ...stop, id: baseId + index })));
  };

  return (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
      {GRADIENT_PRESETS.map(({ id, palette }, index) => (
        <Tooltip key={id} title={t(`bitmapFont.gradients.${id}`)} arrow disableInteractive>
          <ButtonBase
            aria-label={t(`bitmapFont.gradients.${id}`)}
            value={index}
            onClick={handleApply}
            sx={{
              width: 40,
              height: 20,
              border: '1px solid',
              borderColor: 'divider',
              borderRadius: 0.5,
              backgroundImage: `linear-gradient(to right, ${palette.map(({ color, offset }) => `${color} ${offset * 100}%`).join(', ')})`,
              '&:hover': { borderColor: 'primary.main' }
            }}
          />
        </Tooltip>
      ))}
    </Box>
  );
};

export default GradientPresetPicker;
