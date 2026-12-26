import { Children, type FC, Fragment, type ReactNode } from 'react';
import type { SectionProps } from 'src/app/layout/types';

import { Box, Divider, Skeleton, Typography } from '@mui/material';

import { SectionContent } from '../section-content';

import { LoadingSection } from './loading-section';

type Props = SectionProps & {
  title: string;
  width: string;
  sections?: string[];
  children: ReactNode;
};

const Sidebar: FC<Props> = ({ title, width, sections, phase, children }) => {
  const controls = Children.toArray(children);
  const skeleton = sections ? (
    sections.map((name) => <LoadingSection key={name} title={name} />)
  ) : (
    <Skeleton height={40} sx={{ mx: 2 }} />
  );

  return (
    <Box sx={{ bgcolor: 'background.paper', overflow: 'hidden', width, display: 'flex', flexDirection: 'column' }}>
      <Box sx={{ boxShadow: 2, p: 1 }}>
        <Typography variant="body2">{title}</Typography>
      </Box>
      <SectionContent phase={phase} skeleton={skeleton}>
        <Box>
          {controls.map((child, index) => (
            <Fragment key={index}>
              {child}
              {index < controls.length - 1 && <Divider />}
            </Fragment>
          ))}
        </Box>
      </SectionContent>
    </Box>
  );
};

export default Sidebar;
