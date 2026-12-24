/** Track the active project and its workspace metadata. */
import { batch, observable } from '@legendapp/state'

// ============================================================================
// Type Definitions
// ============================================================================

export interface ProjectMeta {
  id: number
  name: string
}

export interface WorkspaceData {
  activeId: number
  projectList: Record<number, ProjectMeta>
}

export interface WorkspaceStoreState {
  workspace: WorkspaceData
}

// ============================================================================
// Store State
// ============================================================================

export const workspaceStore$ = observable<WorkspaceStoreState>({
  workspace: {
    activeId: 0,
    projectList: {},
  },
})

// ============================================================================
// Project Management Actions
// ============================================================================

/**
 * Add a new project
 * Returns 0 on success (new project created), 1 if project already exists
 */
export function addProject(project: Partial<ProjectMeta> = {}): {
  status: number
  id: number
} {
  const projectList = workspaceStore$.workspace.projectList.get()

  // If project ID exists, just select it
  if (project.id && project.id in projectList) {
    workspaceStore$.workspace.activeId.set(project.id)
    return { status: 1, id: project.id }
  }

  // Generate unique name if not provided.
  // Naming convention: first project is "Unnamed", subsequent ones are
  // "Unnamed-1", "Unnamed-2", etc. The suffix is determined by finding
  // the highest existing numeric suffix among "Unnamed" projects.
  let name = project.name || 'Unnamed'
  if (!project.name) {
    const namedList: number[] = []
    Object.values(projectList).forEach((item) => {
      const named = item.name.match(/^Unnamed-?(\d+)?$/)
      if (named) {
        namedList.push(Number(named[1]) || 0)
      }
    })
    if (namedList.length > 0) {
      name = `Unnamed-${Math.max(...namedList) + 1}`
    }
  }

  // Generate unique ID
  const id = project.id || Date.now()

  batch(() => {
    workspaceStore$.workspace.projectList[id].set({ id, name })
    workspaceStore$.workspace.activeId.set(id)
  })

  return { status: 0, id }
}
