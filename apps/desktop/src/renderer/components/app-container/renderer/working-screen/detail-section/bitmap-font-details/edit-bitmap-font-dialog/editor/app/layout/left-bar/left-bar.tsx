import { FunctionComponent } from 'react'
import Sidebar from 'src/app/components/sidebar'

import FontConfig from './components/font-config'
import GlobalMetric from './components/global-metric'
import Glyphs from './components/glyphs'

const LeftBar: FunctionComponent = () => {
  return (
    <Sidebar title='Font Config' width='256px'>
      <FontConfig />
      <Glyphs />
      <GlobalMetric />
    </Sidebar>
  )
}

export default LeftBar
