import SectionHeader from '@bitmap-font/components/section-header';
import type { SidebarSectionId } from '@bitmap-font/types';
import type { FC, ReactNode } from 'react';

import Accordion from '@mui/material/Accordion';
import AccordionDetails from '@mui/material/AccordionDetails';

interface ConfigSectionProps {
  section: SidebarSectionId<'fontConfig'>;
  children: ReactNode;
  onApply?: () => void;
  applyDisabled?: boolean;
}

const ConfigSection: FC<ConfigSectionProps> = ({ section, children, onApply, applyDisabled }) => {
  return (
    <Accordion
      defaultExpanded
      disableGutters
      elevation={0}
      square
      sx={{
        bgcolor: 'transparent',
        flexShrink: section === 'glyphs' ? 1 : 0,
        maxHeight: section === 'font' ? '45%' : undefined,
        '&:before': { display: 'none' }
      }}
    >
      <SectionHeader section={section} onApply={onApply} applyDisabled={applyDisabled} />
      <AccordionDetails sx={{ p: 0 }}>{children}</AccordionDetails>
    </Accordion>
  );
};

export default ConfigSection;
