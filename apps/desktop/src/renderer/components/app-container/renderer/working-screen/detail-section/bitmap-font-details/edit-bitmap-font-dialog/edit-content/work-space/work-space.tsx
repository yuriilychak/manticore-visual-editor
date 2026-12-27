import SectionContent from '@bitmap-font/components/section-content';
import type { SectionProps } from '@bitmap-font/types';
import { type ComponentProps, type FC, memo } from 'react';

import WorkSpaceSkeleton from './work-space-skeleton';
import WorkSpaceView from './work-space-view';

type Props = SectionProps & ComponentProps<typeof WorkSpaceView>;

const WorkSpace: FC<Props> = ({ phase, ...props }) => {
  return (
    <SectionContent phase={phase} skeleton={<WorkSpaceSkeleton />}>
      <WorkSpaceView {...props} />
    </SectionContent>
  );
};

export default memo(WorkSpace);
