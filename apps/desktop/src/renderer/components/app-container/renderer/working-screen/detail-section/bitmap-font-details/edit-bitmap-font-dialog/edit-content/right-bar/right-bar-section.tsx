import { type FC, type ReactNode, type SyntheticEvent, useState } from 'react';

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
  title: string;
  enabled?: boolean;
  onToggle?: () => void;
  children: ReactNode;
  onApply?: () => void;
  applyDisabled?: boolean;
}

const RightBarSection: FC<RightBarSectionProps> = ({ title, children, enabled, onToggle, onApply, applyDisabled }) => {
  const [isOpen, setOpen] = useState(enabled ?? true);
  const handleExpand = (_: SyntheticEvent, expanded: boolean) => setOpen(expanded);
  const handleToggle = () => {
    setOpen(!enabled);
    onToggle?.();
  };

  return (
    <Accordion
      expanded={isOpen}
      onChange={handleExpand}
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
          <Switch
            size="small"
            checked={enabled}
            onChange={handleToggle}
            slotProps={{ input: { 'aria-label': title } }}
          />
        )}
        {onApply && (
          <IconButton
            size="small"
            aria-label={`Apply ${title}`}
            title="Apply effect changes"
            disabled={applyDisabled}
            onClick={onApply}
            sx={{ mr: 2 }}
          >
            <CheckIcon fontSize="small" />
          </IconButton>
        )}
      </Box>
      <AccordionDetails sx={{ p: 0 }}>{children}</AccordionDetails>
    </Accordion>
  );
};

export default RightBarSection;
