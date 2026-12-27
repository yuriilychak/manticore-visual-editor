import SectionContent from '@bitmap-font/components/section-content';
import type { SectionProps } from '@bitmap-font/types';
import { type ComponentProps, type FC, memo } from 'react';

import { SavingContext } from './saving-context';
import WorkSpaceSkeleton from './work-space-skeleton';
import WorkSpaceView from './work-space-view';

type Props = SectionProps & ComponentProps<typeof WorkSpaceView>;

const WorkSpace: FC<Props> = ({ phase, ...props }) => {
  return (
    <SectionContent phase={phase} skeleton={<WorkSpaceSkeleton />}>
      <SavingContext value={phase === 'saving'}>
        <WorkSpaceView {...props} />
      </SavingContext>
    </SectionContent>
  );
};

export default memo(WorkSpace);
