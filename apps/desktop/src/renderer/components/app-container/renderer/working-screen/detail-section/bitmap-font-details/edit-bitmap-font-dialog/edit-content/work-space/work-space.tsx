import SectionContent from '@bitmap-font/components/section-content';
import type { SectionProps } from '@bitmap-font/types';
import { type ComponentProps, type ContextType, type FC, memo } from 'react';

import { WorkspaceContext } from './use-workspace';
import WorkSpaceSkeleton from './work-space-skeleton';
import WorkSpaceView from './work-space-view';

type Props = SectionProps &
  ComponentProps<typeof WorkSpaceView> & { workspace: NonNullable<ContextType<typeof WorkspaceContext>> };

const WorkSpace: FC<Props> = ({ groups, phase, workspace }) => {
  return (
    <WorkspaceContext.Provider value={workspace}>
      <SectionContent phase={phase} skeleton={<WorkSpaceSkeleton />}>
        <WorkSpaceView groups={groups} />
      </SectionContent>
    </WorkspaceContext.Provider>
  );
};

export default memo(WorkSpace);
