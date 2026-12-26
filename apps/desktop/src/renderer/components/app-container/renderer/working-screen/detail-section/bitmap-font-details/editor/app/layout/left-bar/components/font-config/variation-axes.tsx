import Box from '@mui/material/Box'
import MenuItem from '@mui/material/MenuItem'
import Slider from '@mui/material/Slider'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import { FunctionComponent, useCallback, useMemo } from 'react'
import {
  useFontResources,
} from 'src/store/legend'
import { setFontDraft, useFontDraft } from 'src/store/legend/stores/font-draft-store'

const VariationAxes: FunctionComponent = () => {
  const fonts = useFontResources()
  const { variationSettings } = useFontDraft()

  const mainFont = fonts.length > 0 ? fonts[0] : null
  const axes = mainFont?.variationAxes
  const instances = mainFont?.variationInstances

  const handleAxisChange = useCallback(
    (tag: string) => (_event: Event, value: number | number[]) => {
      setFontDraft({ variationSettings: { ...variationSettings, [tag]: value as number } })
    },
    [variationSettings],
  )

  const handleInstanceSelect = useCallback(
    (value: string) => {
      const idx = Number(value)
      if (instances && instances[idx]) {
        setFontDraft({ variationSettings: { ...instances[idx].coordinates } })
      }
    },
    [instances],
  )

  // Find current matching instance index (if any)
  const currentInstanceIdx = useMemo(
    () =>
      instances?.findIndex((inst) =>
        Object.entries(inst.coordinates).every(
          ([tag, val]) => Math.abs((variationSettings[tag] ?? 0) - val) < 0.001,
        ),
      ),
    [instances, variationSettings],
  )

  if (!axes || axes.length === 0) {
    return null
  }

  return (
    <Box>
      {instances && instances.length > 0 && (
        <Box sx={{ mb: 2 }}>
          <TextField
            select
            fullWidth
            label='Instance'
            size='small'
            variant='outlined'
            value={
              currentInstanceIdx !== undefined && currentInstanceIdx >= 0
                ? String(currentInstanceIdx)
                : ''
            }
            onChange={(event) => handleInstanceSelect(event.target.value)}
            sx={{
              '& .MuiOutlinedInput-root': { height: 24 },
              '& .MuiInputLabel-root': { fontSize: '0.75rem' },
              '& .MuiInputLabel-sizeSmall:not(.MuiInputLabel-shrink)': {
                transform: 'translate(9px, 4px) scale(1)',
              },
              '& .MuiSelect-select': { px: 1, py: 0, fontSize: '0.75rem' },
            }}
          >
            <MenuItem value='' disabled>
              <Typography variant='body2' color='text.secondary'>
                Custom
              </Typography>
            </MenuItem>
            {instances.map((inst, idx) => (
              <MenuItem key={idx} value={String(idx)}>
                {inst.name || `Instance ${idx + 1}`}
              </MenuItem>
            ))}
          </TextField>
        </Box>
      )}
      {axes.map((axis) => (
        <Box key={axis.tag} sx={{ mb: 2 }}>
          <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
            <Typography variant='body2'>{axis.name}</Typography>
            <Typography variant='body2'>
              {Math.round(variationSettings[axis.tag] ?? axis.defaultValue)}
            </Typography>
          </Box>
          <Slider
            size='small'
            value={variationSettings[axis.tag] ?? axis.defaultValue}
            min={axis.minValue}
            max={axis.maxValue}
            step={
              axis.tag === 'ital' ? 1 : (axis.maxValue - axis.minValue) / 100
            }
            onChange={handleAxisChange(axis.tag)}
          />
        </Box>
      ))}
    </Box>
  )
}

export default VariationAxes
