import type { ProjectContent } from '@manticore/project/types';
import { createContext, useContext } from 'react';

import type { ProjectActionHandler } from '../../../types';

import type { VisibleProjectItem } from './types';

export type ProjectStructureContextValue = {
  onAction: ProjectActionHandler;
  childrenIdsByParentId: Readonly<Record<number, readonly number[]>>;
  contentById: Readonly<Record<number, ProjectContent>>;
  projectName: string;
  projectPath: string;
  selection: readonly number[];
  selectedIdSet?: ReadonlySet<number>;
  visibleProjectItems: readonly VisibleProjectItem[];
  expandedItemIds: ReadonlySet<number>;
  isPasting: boolean;
};

export const ProjectStructureContext = createContext<ProjectStructureContextValue | null>(null);

export const useProjectStructure = () => {
  const projectStructure = useContext(ProjectStructureContext);

  if (!projectStructure) {
    throw new Error('useProjectStructure must be used within a ProjectStructureContext provider.');
  }

  return projectStructure;
};

type ProjectContentValue = Pick<ProjectStructureContextValue, 'childrenIdsByParentId' | 'contentById' | 'projectPath'>;

export const ProjectContentContext = createContext<ProjectContentValue | null>(null);
export const ProjectPathContext = createContext<string | null>(null);
export const ProjectSelectionContext = createContext<readonly number[]>([]);

export const useProjectContent = () => {
  const content = useContext(ProjectContentContext);
  if (!content) throw new Error('Missing project content provider.');
  return content;
};

export const useProjectPath = () => {
  const path = useContext(ProjectPathContext);
  if (path === null) throw new Error('Missing project path provider.');
  return path;
};

export const useProjectSelection = () => useContext(ProjectSelectionContext);
