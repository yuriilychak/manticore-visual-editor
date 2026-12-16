import Box from '@mui/material/Box'
import { FunctionComponent } from 'react'

import LeftBar from '../LeftBar'
import RightBar from '../RightBar'
import TitleBar from '../TitleBar'
import WorkSpace from '../WorkSpace'
import UpdateToast from './UpdateToast'

type WrapProps = {
  embedded?: boolean
  onSave?: () => Promise<void>
}

const Wrap: FunctionComponent<WrapProps> = ({ embedded = false, onSave }) => {
  return (
    <Box
      sx={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <TitleBar embedded={embedded} onSave={onSave} />
      {!embedded && <UpdateToast />}
      <Box
        sx={{
          display: 'flex',
          flex: 1,
          position: 'relative',
          height: 0,
          overflow: 'hidden',
        }}
      >
        <LeftBar />
        <WorkSpace />
        <RightBar />
      </Box>
    </Box>
  )
}

export default Wrap
