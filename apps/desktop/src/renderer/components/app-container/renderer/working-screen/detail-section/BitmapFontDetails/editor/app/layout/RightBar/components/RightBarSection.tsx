import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import Accordion from '@mui/material/Accordion'
import AccordionDetails from '@mui/material/AccordionDetails'
import AccordionSummary from '@mui/material/AccordionSummary'
import Typography from '@mui/material/Typography'
import { FunctionComponent, ReactNode, useEffect, useState } from 'react'

interface RightBarSectionProps {
  title: ReactNode
  enabled?: boolean
  children: ReactNode
}

const RightBarSection: FunctionComponent<RightBarSectionProps> = ({ title, enabled, children }) => {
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
      </AccordionSummary>
      <AccordionDetails sx={{ p: 0 }}>{children}</AccordionDetails>
    </Accordion>
  )
}

export default RightBarSection
