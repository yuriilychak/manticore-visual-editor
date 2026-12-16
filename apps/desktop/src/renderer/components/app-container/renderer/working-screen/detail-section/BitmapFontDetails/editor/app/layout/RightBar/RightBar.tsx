import { FunctionComponent } from 'react'
import Sidebar from 'src/app/components/Sidebar'
import FillConfig from 'src/app/layout/RightBar/components/FillConfig'
import InnerShadowConfig from 'src/app/layout/RightBar/components/InnerShadowConfig'
import ShadowConfig from 'src/app/layout/RightBar/components/ShadowConfig'
import StrokeConfig from 'src/app/layout/RightBar/components/StrokeConfig'

const RightBar: FunctionComponent = () => {
  return (
    <Sidebar title='Style Config' width='300px'>
      <FillConfig />
      <StrokeConfig />
      <ShadowConfig />
      <InnerShadowConfig />
    </Sidebar>
  )
}

export default RightBar
