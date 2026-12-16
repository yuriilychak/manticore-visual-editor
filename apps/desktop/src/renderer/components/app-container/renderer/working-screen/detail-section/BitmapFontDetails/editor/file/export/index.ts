import c from './fileTypes/c'
import {
  binaryOutput as binary,
  jsonOutput as json,
  textOutput as text,
  xmlOutput as xml,
  type ConfigItem,
} from '@snowb/export-core'

const list = [text, xml, binary, c, json]

export const configList: ConfigItem[] = []

list.forEach(
  ({
    type,
    exts,
    getContent,
    getFiles,
    includePng,
    supportsPixelFormat,
    supportsBlur,
    supportsTextures,
    supportsExtended,
  }) => {
    exts.forEach((ext) => {
      configList.push({
        id: type + ext,
        ext,
        type,
        getContent,
        getFiles,
        includePng,
        supportsPixelFormat,
        supportsBlur,
        supportsTextures,
        supportsExtended,
          })
    })
  },
)

export { default as exportFile } from './exportFile'
export { toBmfInfo } from '@snowb/export-core'
export type * from '@snowb/export-core'
export default configList
