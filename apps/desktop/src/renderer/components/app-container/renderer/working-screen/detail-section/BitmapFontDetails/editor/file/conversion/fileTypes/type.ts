import type { IProject } from 'src/file/conversion/projectData'

export type CheckFunction = (fileSource: unknown) => boolean

export type DecodeProjectFunction = (buffer: unknown) => IProject

export interface ConversionFileItem {
  ext: string
  check: CheckFunction
  decode: DecodeProjectFunction
}
