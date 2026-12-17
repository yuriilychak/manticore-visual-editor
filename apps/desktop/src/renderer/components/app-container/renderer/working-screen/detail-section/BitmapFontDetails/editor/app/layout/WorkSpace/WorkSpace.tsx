import Box from '@mui/material/Box'
import { FunctionComponent } from 'react'

import MainView from './modules/MainView'
import { useCombinedFontPreview } from './modules/MainView/useCombinedFontPreview'
import Preview from './modules/Preview'
import ProjectTabs from './modules/ProjectTabs'

const WorkSpace: FunctionComponent = () => {
  const { font, error } = useCombinedFontPreview()

  return (
    <Box
      sx={{
        position: 'relative',
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        minHeight: 0,
        width: 0,
        gap: '4px',
      }}
    >
      <Box sx={{ display: 'flex', flex: 1, minHeight: 0, flexDirection: 'column' }}>
        <ProjectTabs />
        <MainView font={font} error={error} />
      </Box>
      <Preview font={font} />
    </Box>
  )
}

export default WorkSpace
