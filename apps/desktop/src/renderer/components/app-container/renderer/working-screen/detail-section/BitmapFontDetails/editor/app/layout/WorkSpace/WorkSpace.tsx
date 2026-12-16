import Box from '@mui/material/Box'
import { FunctionComponent } from 'react'

import MainView from './modules/MainView'
import ProjectTabs from './modules/ProjectTabs'

const WorkSpace: FunctionComponent = () => {
  return (
    <Box
      sx={{
        position: 'relative',
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        width: 0,
      }}
    >
      <ProjectTabs />
      <MainView />
    </Box>
  )
}

export default WorkSpace
