import { STYLES } from '@bitmap-font/constants';
import { sectionTitle } from '@bitmap-font/section-title';
import type { SidebarSectionId } from '@bitmap-font/types';
import type { FC, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import CheckIcon from '@mui/icons-material/Check';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import Accordion from '@mui/material/Accordion';
import AccordionDetails from '@mui/material/AccordionDetails';
import AccordionSummary from '@mui/material/AccordionSummary';
import Box from '@mui/material/Box';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';

interface ConfigSectionProps {
  section: SidebarSectionId<'fontConfig'>;
  children: ReactNode;
  onApply?: () => void;
  applyDisabled?: boolean;
}

const ConfigSection: FC<ConfigSectionProps> = ({ section, children, onApply, applyDisabled }) => {
  const { t } = useTranslation();
  const title = sectionTitle(t, section);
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
      <Box component="span" sx={{ display: 'flex', alignItems: 'center' }}>
        <AccordionSummary
          expandIcon={<ExpandMoreIcon sx={STYLES.expandIcon} />}
          sx={{
            flex: 1,
            px: 2,
            minHeight: 32,
            '&.Mui-expanded': { minHeight: 32 },
            '& .MuiAccordionSummary-content': { my: 0 },
            '& .MuiAccordionSummary-content.Mui-expanded': { my: 0 }
          }}
        >
          <Typography component="span" variant="subtitle2">
            {title}
          </Typography>
        </AccordionSummary>
        {onApply && (
          <IconButton
            size="small"
            aria-label={t('bitmapFont.applySectionChanges', { title })}
            title={t('bitmapFont.applyChanges')}
            disabled={applyDisabled}
            onClick={onApply}
            sx={{ mr: 2 }}
          >
            <CheckIcon sx={STYLES.applyIcon} />
          </IconButton>
        )}
      </Box>
      <AccordionDetails sx={{ p: 0 }}>{children}</AccordionDetails>
    </Accordion>
  );
};

export default ConfigSection;
