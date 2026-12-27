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
import Switch from '@mui/material/Switch';
import Typography from '@mui/material/Typography';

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
  const { t } = useTranslation();
  const title = sectionTitle(t, section);

  return (
    <Accordion
      expanded={expanded}
      onChange={(_, next) => onExpand(next)}
      disableGutters
      elevation={0}
      square
      sx={{ bgcolor: 'transparent', '&:before': { display: 'none' } }}
    >
      <Box component="span" sx={{ display: 'flex', alignItems: 'center' }}>
        <AccordionSummary
          expandIcon={<ExpandMoreIcon />}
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
        {onToggle && (
          <Switch size="small" checked={enabled} onChange={onToggle} slotProps={{ input: { 'aria-label': title } }} />
        )}
        {onApply && (
          <IconButton
            size="small"
            aria-label={t('bitmapFont.applyEffect', { title })}
            title={t('bitmapFont.applyEffectChanges')}
            disabled={applyDisabled}
            onClick={onApply}
            sx={{ mr: 2 }}
          >
            <CheckIcon fontSize="small" />
          </IconButton>
        )}
      </Box>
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
