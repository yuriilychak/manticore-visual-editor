import FormControl from '@mui/material/FormControl'
import InputLabel from '@mui/material/InputLabel'
import MenuItem from '@mui/material/MenuItem'
import Select from '@mui/material/Select'
import { FunctionComponent, useId } from 'react'
import { useFontResources } from 'src/store/legend'

const GlyphFontSelect: FunctionComponent<{ sourceIndex: number | null; onChange: (index: number) => void }> = ({ sourceIndex, onChange }) => {
  const labelId = useId()
  const fonts = useFontResources()
  const attachedFonts = [...fonts].sort(
    (a, b) => (a.sourceIndex ?? Infinity) - (b.sourceIndex ?? Infinity),
  )

  return (
    <FormControl fullWidth size='small'>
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
