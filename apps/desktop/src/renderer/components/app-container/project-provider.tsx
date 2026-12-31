import { type FC, type PropsWithChildren, useMemo } from 'react';

import {
  ProjectContentContext,
  ProjectPathContext,
  ProjectSelectionContext,
  ProjectStructureContext,
  type ProjectStructureContextValue
} from './project-structure-context';

const ProjectProvider: FC<PropsWithChildren<{ value: ProjectStructureContextValue }>> = ({ children, value }) => {
  const { childrenIdsByParentId, contentById, projectPath, selection } = value;
  const content = useMemo(
    () => ({ childrenIdsByParentId, contentById, projectPath }),
    [childrenIdsByParentId, contentById, projectPath]
  );
  return (
    <ProjectPathContext.Provider value={projectPath}>
      <ProjectContentContext.Provider value={content}>
        <ProjectSelectionContext.Provider value={selection}>
          <ProjectStructureContext.Provider value={value}>{children}</ProjectStructureContext.Provider>
        </ProjectSelectionContext.Provider>
      </ProjectContentContext.Provider>
    </ProjectPathContext.Provider>
  );
};

export default ProjectProvider;
