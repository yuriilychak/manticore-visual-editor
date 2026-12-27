import { SIDEBAR_SECTIONS } from '@bitmap-font/constants';
import { sectionTitle } from '@bitmap-font/section-title';
import type { SectionProps, SidebarId } from '@bitmap-font/types';
import { Children, type FC, Fragment, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { Box, Divider, Skeleton, Typography } from '@mui/material';

import SectionContent from '../section-content';

import LoadingSection from './loading-section';

type Props = SectionProps & {
  sidebar: SidebarId;
  width: string;
  children: ReactNode;
};

const Sidebar: FC<Props> = ({ sidebar, width, phase, children }) => {
  const { t } = useTranslation();
  const controls = Children.toArray(children);
  const sections = SIDEBAR_SECTIONS[sidebar];
  const skeleton = sections.length ? (
    sections.map((name) => <LoadingSection key={name} title={sectionTitle(t, name)} />)
  ) : (
    <Skeleton height={40} sx={{ mx: 2 }} />
  );

  return (
    <Box sx={{ bgcolor: 'background.paper', overflow: 'hidden', width, display: 'flex', flexDirection: 'column' }}>
      <Box sx={{ boxShadow: 2, p: 1, flexShrink: 0 }}>
        <Typography variant="body1">{sectionTitle(t, sidebar)}</Typography>
      </Box>
      <SectionContent phase={phase} skeleton={skeleton}>
        <Box
          sx={{
            display: 'flex',
            flexDirection: 'column',
            height: '100%',
            gap: sidebar === 'styleConfig' ? '8px' : 0,
            '& > .MuiAccordion-root': {
              display: 'flex',
              flexDirection: 'column',
              '&.Mui-expanded': { minHeight: 72 },
              '&:not(.Mui-expanded)': { flexShrink: 0 },
              '& > .MuiAccordion-heading': { flexShrink: 0 },
              '& > .MuiCollapse-entered': { overflowY: 'auto' }
            }
          }}
        >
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
