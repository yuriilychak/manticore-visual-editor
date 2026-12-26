import Box from '@mui/material/Box'
import ClickAwayListener from '@mui/material/ClickAwayListener'
import { FunctionComponent, useRef, useState } from 'react'
import { SWATCH_CHECKERBOARD } from 'src/app/checkerboard'

import WrappedSketchPicker from '../wrapped-sketch-picker'

export interface ColorInputProps {
  color?: string
  onChange?: (color: string) => void
}

const ColorInput: FunctionComponent<ColorInputProps> = (
  props: ColorInputProps,
) => {
  const { color, onChange } = props
  const anchorEl = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)

  return (
    <ClickAwayListener
      mouseEvent='onMouseDown'
      onClickAway={() => setOpen(false)}
    >
      <Box
        aria-hidden
        sx={{
          display: 'inline-block',
          cursor: 'pointer',
          ...SWATCH_CHECKERBOARD,
        }}
        ref={anchorEl}
      >
        <Box
          aria-hidden
          sx={{
            width: '46px',
            height: '24px',
            border: '5px solid',
            borderColor: 'primary.main',
            backgroundColor: props.color,
          }}
          onClick={() => setOpen(!open)}
        />
        <WrappedSketchPicker
          open={open}
          anchorEl={anchorEl.current}
          color={color || '#000000'}
          onChange={onChange}
        />
      </Box>
    </ClickAwayListener>
  )
}

export default ColorInput
