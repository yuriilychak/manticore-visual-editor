import SectionContent from '@bitmap-font/components/section-content';
import type { SectionProps } from '@bitmap-font/types';
import { type FC, useReducer } from 'react';

import { INITIAL_WORKSPACE, workspaceReducer } from './reducer';
import { WorkspaceContext } from './use-workspace';
import WorkSpaceSkeleton from './work-space-skeleton';
import WorkSpaceView from './work-space-view';

const WorkSpace: FC<SectionProps> = ({ phase }) => {
  const workspace = useReducer(workspaceReducer, INITIAL_WORKSPACE);

  return (
    <WorkspaceContext.Provider value={workspace}>
      <SectionContent phase={phase} skeleton={<WorkSpaceSkeleton />}>
        <WorkSpaceView />
      </SectionContent>
    </WorkspaceContext.Provider>
  );
};

export default WorkSpace;
