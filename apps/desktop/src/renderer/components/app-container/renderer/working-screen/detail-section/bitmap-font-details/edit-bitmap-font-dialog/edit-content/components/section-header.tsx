import { STYLES } from '@bitmap-font/constants';
import { sectionTitle } from '@bitmap-font/section-title';
import type { SidebarSectionId } from '@bitmap-font/types';
import { type FC, type ReactNode, useId } from 'react';
import { useTranslation } from 'react-i18next';

import CheckIcon from '@mui/icons-material/Check';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import AccordionSummary from '@mui/material/AccordionSummary';
import Box from '@mui/material/Box';
import Checkbox from '@mui/material/Checkbox';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';

type Props = {
  section: SidebarSectionId;
  loading?: boolean;
  enabled?: boolean;
  onToggle?: () => void;
  onApply?: () => void;
  applyDisabled?: boolean;
  children?: ReactNode;
};

const SectionHeader: FC<Props> = ({ section, loading, enabled, onToggle, onApply, applyDisabled, children }) => {
  const { t } = useTranslation();
  const summaryId = useId();
  const title = sectionTitle(t, section);
  const pending = !!loading && (section === 'stroke' || section === 'shadow' || section === 'innerShadow');
  const isFontSection = section === 'font';

  return (
    <Box component="span" sx={{ display: 'flex', alignItems: 'center', px: 0.5, minHeight: 32 }}>
      <Checkbox
        size="small"
        checked={!pending && (enabled ?? true)}
        indeterminate={pending}
        disabled={loading || !onToggle}
        onChange={onToggle}
        slotProps={{ input: { 'aria-label': title, 'aria-checked': pending ? 'mixed' : undefined } }}
        sx={{ p: '8px', '& .MuiSvgIcon-root': STYLES.sectionIcon }}
      />
      <Typography
        component="label"
        htmlFor={loading ? undefined : summaryId}
        variant="subtitle2"
        sx={{ flex: 1, cursor: loading ? 'default' : 'pointer', lineHeight: '20px' }}
      >
        {title}
      </Typography>
      {children}
      {onApply && (
        <IconButton
          size="small"
          aria-label={t(isFontSection ? 'bitmapFont.applySectionChanges' : 'bitmapFont.applyEffect', { title })}
          title={t(isFontSection ? 'bitmapFont.applyChanges' : 'bitmapFont.applyEffectChanges')}
          disabled={applyDisabled}
          onClick={onApply}
        >
          <CheckIcon sx={STYLES.actionIcon} />
        </IconButton>
      )}
      {loading ? (
        <ExpandMoreIcon sx={{ ...STYLES.sectionIcon, mx: '8px' }} />
      ) : (
        <AccordionSummary
          id={summaryId}
          aria-label={title}
          expandIcon={<ExpandMoreIcon sx={STYLES.sectionIcon} />}
          sx={{
            width: 32,
            minHeight: 32,
            p: 0,
            justifyContent: 'center',
            '&.Mui-expanded': { minHeight: 32 },
            '& .MuiAccordionSummary-content': { display: 'none' }
          }}
        />
      )}
    </Box>
  );
};

export default SectionHeader;
