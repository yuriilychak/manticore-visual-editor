import { FunctionComponent } from 'react'
import Sidebar from 'src/app/components/Sidebar'

import FontConfig from './components/FontConfig'
import GlobalMetric from './components/GlobalMetric'
import Glyphs from './components/Glyphs'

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
