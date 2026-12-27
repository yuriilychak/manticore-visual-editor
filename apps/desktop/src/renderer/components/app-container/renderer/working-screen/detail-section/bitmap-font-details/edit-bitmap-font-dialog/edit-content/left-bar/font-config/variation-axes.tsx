import type { FontResource } from '@bitmap-font/store/style-store';
import type { FieldProps } from '@bitmap-font/types';
import { type FC, useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import Box from '@mui/material/Box';
import MenuItem from '@mui/material/MenuItem';
import Slider from '@mui/material/Slider';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';

type VariationAxesProps = FieldProps<Record<string, number>, 'variationSettings'> & {
  variationAxes: NonNullable<FontResource['variationAxes']>;
  variationInstances?: FontResource['variationInstances'];
};

const VariationAxes: FC<VariationAxesProps> = ({
  id,
  value,
  onChange,
  variationAxes: axes,
  variationInstances: instances
}) => {
  const { t } = useTranslation();

  const handleAxisChange = (tag: string) => (_event: Event, next: number | number[]) => {
    if (typeof next === 'number') onChange({ ...value, [tag]: next }, id);
  };

  const handleInstanceSelect = (index: string) => {
    const instance = instances?.[Number(index)];
    if (instance) onChange({ ...instance.coordinates }, id);
  };

  const currentInstanceIdx = useMemo(
    () =>
      instances?.findIndex((inst) =>
        Object.entries(inst.coordinates).every(([tag, val]) => Math.abs((value[tag] ?? 0) - val) < 0.001)
      ),
    [instances, value]
  );

  return (
    <Box sx={{ px: 2, my: 4 }}>
      {instances && instances.length > 0 && (
        <Box sx={{ mb: 2 }}>
          <TextField
            select
            fullWidth
            name={id}
            label={t(`bitmapFont.${id}`)}
            size="small"
            variant="outlined"
            value={currentInstanceIdx !== undefined && currentInstanceIdx >= 0 ? String(currentInstanceIdx) : ''}
            onChange={(event) => handleInstanceSelect(event.target.value)}
            sx={{
              '& .MuiOutlinedInput-root': { height: 24 },
              '& .MuiInputLabel-root': { fontSize: '0.75rem' },
              '& .MuiInputLabel-sizeSmall:not(.MuiInputLabel-shrink)': {
                transform: 'translate(9px, 4px) scale(1)'
              },
              '& .MuiSelect-select': { px: 1, py: 0, fontSize: '0.75rem' }
            }}
          >
            <MenuItem value="" disabled>
              <Typography variant="body2" color="text.secondary">
                {t(`bitmapFont.${id}Custom`)}
              </Typography>
            </MenuItem>
            {instances.map((inst, idx) => (
              <MenuItem key={idx} value={String(idx)}>
                {inst.name || t(`bitmapFont.${id}Fallback`, { index: idx + 1 })}
              </MenuItem>
            ))}
          </TextField>
        </Box>
      )}
      {axes.map((axis) => (
        <Box key={axis.tag} sx={{ mb: 2 }}>
          <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
            <Typography variant="body2">{axis.name}</Typography>
            <Typography variant="body2">{Math.round(value[axis.tag] ?? axis.defaultValue)}</Typography>
          </Box>
          <Slider
            aria-label={axis.name}
            size="small"
            value={value[axis.tag] ?? axis.defaultValue}
            min={axis.minValue}
            max={axis.maxValue}
            step={axis.tag === 'ital' ? 1 : (axis.maxValue - axis.minValue) / 100}
            onChange={handleAxisChange(axis.tag)}
          />
        </Box>
      ))}
    </Box>
  );
};

export default VariationAxes;
