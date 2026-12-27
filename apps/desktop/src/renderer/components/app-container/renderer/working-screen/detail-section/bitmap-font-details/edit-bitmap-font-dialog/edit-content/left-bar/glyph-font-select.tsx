import { useFontResources } from '@bitmap-font/store'
import { FunctionComponent, useId } from 'react'

import FormControl from '@mui/material/FormControl'
import InputLabel from '@mui/material/InputLabel'
import MenuItem from '@mui/material/MenuItem'
import Select from '@mui/material/Select'

const GlyphFontSelect: FunctionComponent<{ sourceIndex: number | null; onChange: (index: number) => void }> = ({ sourceIndex, onChange }) => {
  const labelId = useId()
  const fonts = useFontResources()
  const attachedFonts = [...fonts].sort(
    (a, b) => (a.sourceIndex ?? Infinity) - (b.sourceIndex ?? Infinity),
  )

  return (
    <FormControl
      fullWidth
      size='small'
      sx={{
        '& .MuiOutlinedInput-root': { height: 24 },
        '& .MuiInputLabel-root': { fontSize: '0.75rem' },
        '& .MuiInputLabel-sizeSmall:not(.MuiInputLabel-shrink)': {
          transform: 'translate(9px, 4px) scale(1)',
        },
        '& .MuiSelect-select': { px: 1, py: 0, fontSize: '0.75rem' },
      }}
    >
      <InputLabel id={labelId}>Font for charset</InputLabel>
      <Select
        labelId={labelId}
        label='Font for charset'
        value={String(attachedFonts.some((font) => font.sourceIndex === sourceIndex)
          ? sourceIndex
          : attachedFonts[0]?.sourceIndex ?? '')}
        disabled={attachedFonts.length === 0}
        onChange={(event) => onChange(Number(event.target.value))}
      >
        {attachedFonts.map((font) => (
          <MenuItem key={font.family} value={String(font.sourceIndex)}>
            {font.sourceName ?? font.family}
          </MenuItem>
        ))}
      </Select>
    </FormControl>
  )
}

export default GlyphFontSelect
