import Box from '@mui/material/Box'
import { FunctionComponent, useEffect, useState } from 'react'
import { useOutputFont } from 'src/store/legend'
import type { CombinedFontPreview } from '../MainView/useCombinedFontPreview'

import PreviewCanvas from './PreviewCanvas'
import PreviewKerning from './PreviewKerning'
import PreviewMetric from './PreviewMetric'
import PreviewText from './PreviewText'

const Preview: FunctionComponent<{ font: CombinedFontPreview | null }> = ({ font }) => {
  const outputSize = useOutputFont().size
  const [fontSize, setFontSize] = useState(outputSize)
  const [isDarkBg, setIsDarkBg] = useState(false)

  useEffect(() => setFontSize(outputSize), [outputSize])

  return (
    <Box sx={{ display: 'flex', flex: '0 0 160px', minHeight: 0, borderTop: 1, borderColor: 'divider' }}>
      <Box sx={{ flex: '0 0 300px', minWidth: 0, overflow: 'auto', borderRight: 1, borderColor: 'divider' }}>
        <PreviewText
          fontSize={fontSize}
          onFontSizeChange={setFontSize}
          isDarkBg={isDarkBg}
          onToggleBackground={() => setIsDarkBg((current) => !current)}
        />
        <PreviewMetric />
        <PreviewKerning />
      </Box>
      <PreviewCanvas font={font} fontSize={fontSize} isDarkBg={isDarkBg} />
    </Box>
  )
}

export default Preview
