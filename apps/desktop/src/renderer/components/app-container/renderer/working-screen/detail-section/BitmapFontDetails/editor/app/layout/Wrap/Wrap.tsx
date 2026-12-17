import Box from '@mui/material/Box'
import { FunctionComponent } from 'react'

import LeftBar from '../LeftBar'
import RightBar from '../RightBar'
import WorkSpace from '../WorkSpace'
import UpdateToast from './UpdateToast'

type WrapProps = {
  embedded?: boolean
}

const Wrap: FunctionComponent<WrapProps> = ({ embedded = false }) => {
  return (
    <Box
      sx={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {!embedded && <UpdateToast />}
      <Box
        sx={{
          display: 'flex',
          flex: 1,
          position: 'relative',
          height: 0,
          overflow: 'hidden',
          gap: '4px',
          p: '4px',
        }}
      >
        <LeftBar />
        <WorkSpace embedded={embedded} />
        <RightBar />
      </Box>
    </Box>
  )
}

export default Wrap
