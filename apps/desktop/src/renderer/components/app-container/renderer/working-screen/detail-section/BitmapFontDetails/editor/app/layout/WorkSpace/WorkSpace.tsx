import { FunctionComponent, useState } from 'react'
import { useGlyphGroups } from 'src/store/legend'
import { getAtlasNames } from 'src/store/legend/glyphGroups'

import Box from '@mui/material/Box'
import Tab from '@mui/material/Tab'
import Tabs from '@mui/material/Tabs'

import MainView from './modules/MainView'
import { useCombinedFontPreview } from './modules/MainView/useCombinedFontPreview'
import Preview from './modules/Preview'
import ProjectTabs from './modules/ProjectTabs'

const WorkSpace: FunctionComponent<{ embedded?: boolean }> = ({ embedded = false }) => {
  const { font, error } = useCombinedFontPreview()
  const groups = useGlyphGroups()
  const [selectedAtlas, setSelectedAtlas] = useState('Latin')
  const atlasNames = getAtlasNames(groups)
  const activeAtlas = atlasNames.includes(selectedAtlas) ? selectedAtlas : 'Latin'
  const atlasIndex = font?.atlasNames.indexOf(activeAtlas) ?? 0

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
        {embedded ? (
          <Tabs
            value={activeAtlas}
            onChange={(_, name: string) => setSelectedAtlas(name)}
            variant='scrollable'
            sx={{ minHeight: 34, bgcolor: 'background.sidebar' }}
            slotProps={{ indicator: { hidden: true } }}
          >
            {atlasNames.map((name) => (
              <Tab
                key={name}
                value={name}
                label={name}
                sx={{ minHeight: 34, minWidth: 80, textTransform: 'none', color: 'text.secondary', '&.Mui-selected': { color: '#fff', bgcolor: 'background.default' } }}
              />
            ))}
          </Tabs>
        ) : <ProjectTabs />}
        <MainView font={font} error={error} atlasIndex={Math.max(0, atlasIndex)} atlasName={activeAtlas} />
      </Box>
      <Preview font={font} error={error} />
    </Box>
  )
}

export default WorkSpace
