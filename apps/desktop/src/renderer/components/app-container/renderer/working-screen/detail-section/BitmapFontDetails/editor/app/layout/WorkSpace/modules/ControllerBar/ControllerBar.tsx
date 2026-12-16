import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import ClickAwayListener from '@mui/material/ClickAwayListener'
import MenuItem from '@mui/material/MenuItem'
import MenuList from '@mui/material/MenuList'
import Paper from '@mui/material/Paper'
import Popper from '@mui/material/Popper'
import Slider from '@mui/material/Slider'
import { FunctionComponent, useRef, useState } from 'react'
import {
  setIsDarkBg,
  setTransform,
  useIsDarkBg,
  useScale,
} from 'src/store/legend'

const SCALE_PRESETS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 5, 10]
const SLIDER_WIDTH = '200px'

const ControllerBar: FunctionComponent = () => {
  const scale = useScale()
  const isDarkBg = useIsDarkBg()
  const [open, setOpen] = useState(false)
  const anchorRef = useRef<HTMLButtonElement>(null)
  const handleToggle = () => {
    setOpen((prevOpen) => !prevOpen)
  }

  const handleClose = (event: MouseEvent | TouchEvent) => {
    if (
      anchorRef.current &&
      anchorRef.current.contains(event.target as HTMLElement)
    ) {
      return
    }

    setOpen(false)
  }

  const handleChange = (_event: unknown, val: number | number[]) => {
    setTransform({ scale: val as number })
  }

  const handleSelect = (val: number) => {
    handleChange(null, val)
    setOpen(false)
  }

  return (
    <Box
      sx={{
        position: 'absolute',
        bottom: 12,
        right: 12,
        zIndex: 10,
        display: 'flex',
        alignItems: 'center',
        gap: 1,
        px: 1.5,
        py: 0.5,
        borderRadius: 1,
        bgcolor: 'background.paper',
        boxShadow: 2,
      }}
      onClick={(event) => event.stopPropagation()}
    >
      <Slider
        sx={{
          width: SLIDER_WIDTH,
        }}
        value={scale}
        min={0.01}
        max={10}
        step={0.01}
        onChange={handleChange}
      />
      <Button ref={anchorRef} onClick={handleToggle}>
        {`${Math.round(scale * 1000) / 10}%`}
      </Button>
      <Box
        component='button'
        type='button'
        aria-label='Toggle checkerboard background'
        title='Toggle checkerboard background'
        onClick={() => setIsDarkBg(!isDarkBg)}
        sx={{
          width: 24,
          height: 24,
          flex: '0 0 auto',
          borderRadius: '50%',
          border: '2px solid rgba(133, 133, 133, 0.7)',
          cursor: 'pointer',
          backgroundColor: isDarkBg ? '#272727' : '#ececec',
        }}
      />
      <Popper open={open} anchorEl={anchorRef.current} placement='top-end'>
        <Paper>
          <ClickAwayListener onClickAway={handleClose}>
            <MenuList>
              {SCALE_PRESETS.map((n) => (
                <MenuItem key={n} onClick={() => handleSelect(n)}>
                  {`${n * 100}%`}
                </MenuItem>
              ))}
            </MenuList>
          </ClickAwayListener>
        </Paper>
      </Popper>
    </Box>
  )
}

export default ControllerBar
