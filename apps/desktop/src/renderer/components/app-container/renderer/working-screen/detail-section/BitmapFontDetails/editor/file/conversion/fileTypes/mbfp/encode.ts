import type { IProject } from '../../projectData'

import { encodeProject } from './codec'

export default function encode(project: IProject): Uint8Array {
  if (!project) throw new Error('Project is required')
  return encodeProject(project)
}
