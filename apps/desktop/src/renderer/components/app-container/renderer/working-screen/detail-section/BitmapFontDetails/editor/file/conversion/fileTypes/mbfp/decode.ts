import type { DecodeProjectFunction } from '../type'

import { decodeProject } from './codec'

const decode: DecodeProjectFunction = (buffer) => {
  if (!(buffer instanceof ArrayBuffer)) throw new Error('Invalid bitmap font project buffer')
  return decodeProject(buffer)
}

export default decode
