import SectionContent from '@bitmap-font/components/section-content';
import type { SectionProps } from '@bitmap-font/types';
import { type ComponentProps, type FC, useReducer } from 'react';

import { INITIAL_WORKSPACE, workspaceReducer } from './reducer';
import { WorkspaceContext } from './use-workspace';
import WorkSpaceSkeleton from './work-space-skeleton';
import WorkSpaceView from './work-space-view';

type Props = SectionProps & ComponentProps<typeof WorkSpaceView>;

const WorkSpace: FC<Props> = ({ groups, phase }) => {
  const workspace = useReducer(workspaceReducer, INITIAL_WORKSPACE);

  return (
    <WorkspaceContext.Provider value={workspace}>
      <SectionContent phase={phase} skeleton={<WorkSpaceSkeleton />}>
        <WorkSpaceView groups={groups} />
      </SectionContent>
    </WorkspaceContext.Provider>
  );
};

export default WorkSpace;
