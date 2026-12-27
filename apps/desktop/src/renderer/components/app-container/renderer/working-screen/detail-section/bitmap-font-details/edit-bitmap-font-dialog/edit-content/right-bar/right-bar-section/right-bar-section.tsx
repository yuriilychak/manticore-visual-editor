import { STYLES } from '@bitmap-font/constants';
import { sectionTitle } from '@bitmap-font/section-title';
import type { SidebarSectionId } from '@bitmap-font/types';
import { type FC, type ReactNode, useId } from 'react';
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
  const summaryId = useId();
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
      <Box component="span" sx={{ display: 'flex', alignItems: 'center', px: 2 }}>
        <Typography
          component="label"
          htmlFor={summaryId}
          variant="subtitle2"
          sx={{ flex: 1, cursor: 'pointer', lineHeight: '32px' }}
        >
          {title}
        </Typography>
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
          >
            <CheckIcon sx={STYLES.applyIcon} />
          </IconButton>
        )}
        <AccordionSummary
          id={summaryId}
          aria-label={title}
          expandIcon={<ExpandMoreIcon sx={STYLES.expandIcon} />}
          sx={{
            width: 32,
            minHeight: 32,
            p: 0,
            justifyContent: 'center',
            '&.Mui-expanded': { minHeight: 32 },
            '& .MuiAccordionSummary-content': { display: 'none' }
          }}
        />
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
