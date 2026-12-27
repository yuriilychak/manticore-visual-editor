import SectionHeader from '@bitmap-font/components/section-header';
import type { SidebarSectionId } from '@bitmap-font/types';
import type { FC, ReactNode } from 'react';

import Accordion from '@mui/material/Accordion';
import AccordionDetails from '@mui/material/AccordionDetails';

interface RightBarSectionProps {
  section: SidebarSectionId<'styleConfig'>;
  expanded: boolean;
  onExpand: (expanded: boolean) => void;
  enabled?: boolean;
  onToggle?: () => void;
  children: ReactNode;
  onApply?: () => void;
  applyDisabled?: boolean;
}

const RightBarSection: FC<RightBarSectionProps> = ({
  section,
  children,
  expanded,
  onExpand,
  enabled,
  onToggle,
  onApply,
  applyDisabled
}) => {
  return (
    <Accordion
      expanded={expanded}
      onChange={(_, next) => onExpand(next)}
      disableGutters
      elevation={0}
      square
      sx={{ bgcolor: 'transparent', '&:before': { display: 'none' } }}
    >
      <SectionHeader
        section={section}
        enabled={enabled}
        onToggle={onToggle}
        onApply={onApply}
        applyDisabled={applyDisabled}
      />
      <AccordionDetails
        sx={{
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
          px: 2,
          py: '8px',
          ...(enabled === false && { opacity: 0.3, pointerEvents: 'none' })
        }}
      >
        {children}
      </AccordionDetails>
    </Accordion>
  );
};

export default RightBarSection;
