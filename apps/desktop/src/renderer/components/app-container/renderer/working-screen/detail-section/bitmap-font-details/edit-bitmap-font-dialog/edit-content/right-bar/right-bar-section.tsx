import { FunctionComponent, ReactNode, useEffect, useState } from 'react'

import CheckIcon from '@mui/icons-material/Check'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import Accordion from '@mui/material/Accordion'
import AccordionDetails from '@mui/material/AccordionDetails'
import AccordionSummary from '@mui/material/AccordionSummary'
import IconButton from '@mui/material/IconButton'
import Typography from '@mui/material/Typography'

interface RightBarSectionProps {
  title: ReactNode
  enabled?: boolean
  onApply?: () => void
  applyDisabled?: boolean
  applyLabel?: string
  children: ReactNode
}

const RightBarSection: FunctionComponent<RightBarSectionProps> = ({ title, enabled, children, onApply, applyDisabled, applyLabel }) => {
  const [open, setOpen] = useState(enabled ?? true)

  useEffect(() => {
    if (enabled !== undefined) setOpen(enabled)
  }, [enabled])

  return (
    <Accordion
      disableGutters
      elevation={0}
      expanded={open}
      onChange={(_, nextExpanded) => setOpen(nextExpanded)}
      square
      sx={{ bgcolor: 'transparent', '&:before': { display: 'none' } }}
    >
      <AccordionSummary
        expandIcon={<ExpandMoreIcon />}
        sx={{
          px: 2,
          minHeight: 32,
          '&.Mui-expanded': { minHeight: 32 },
          '& .MuiAccordionSummary-content': { my: 0 },
          '& .MuiAccordionSummary-content.Mui-expanded': { my: 0 },
          '& .MuiFormControlLabel-label': { typography: 'subtitle2' },
        }}
      >
        {typeof title === 'string' ? <Typography variant='subtitle2'>{title}</Typography> : title}
        {onApply && <IconButton size='small' aria-label={`Apply ${applyLabel ?? (typeof title === 'string' ? title : 'effect')}`} title='Apply effect changes' disabled={applyDisabled} onClick={(event) => { event.stopPropagation(); onApply() }} onKeyDown={(event) => event.stopPropagation()} sx={{ ml: 'auto', mr: 1 }}><CheckIcon fontSize='small' /></IconButton>}
      </AccordionSummary>
      <AccordionDetails sx={{ p: 0 }}>{children}</AccordionDetails>
    </Accordion>
  )
}

export default RightBarSection
