import Box from '@mui/material/Box'
import { FunctionComponent } from 'react'

import LeftBar from '../LeftBar'
import RightBar from '../RightBar'
import WorkSpace from '../WorkSpace'
import LoadingLayout from './LoadingLayout'
import UpdateToast from './UpdateToast'

type WrapProps = {
  embedded?: boolean
  isLoading?: boolean
  loadingLabel?: string
  renderEditor?: boolean
}

const Wrap: FunctionComponent<WrapProps> = ({ embedded = false, isLoading = false, loadingLabel, renderEditor = true }) => {
  return (
    <Box sx={{ height: '100%', position: 'relative', width: '100%' }}>
      {renderEditor && <Box
        sx={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          visibility: isLoading ? 'hidden' : 'visible',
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
      </Box>}
      {isLoading && <Box sx={{ inset: 0, position: 'absolute' }}><LoadingLayout label={loadingLabel} /></Box>}
    </Box>
  )
}

export default Wrap
