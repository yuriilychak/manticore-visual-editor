import { FunctionComponent, ReactNode } from 'react'

import CheckIcon from '@mui/icons-material/Check'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import Accordion from '@mui/material/Accordion'
import AccordionDetails from '@mui/material/AccordionDetails'
import AccordionSummary from '@mui/material/AccordionSummary'
import IconButton from '@mui/material/IconButton'
import Typography from '@mui/material/Typography'

interface ConfigSectionProps {
  title: string | ReactNode
  children: ReactNode
  onApply?: () => void
  applyDisabled?: boolean
}

const ConfigSection: FunctionComponent<ConfigSectionProps> = ({
  title,
  children,
  onApply,
  applyDisabled,
}) => {
  return (
    <Accordion defaultExpanded disableGutters elevation={0} square sx={{ bgcolor: 'transparent', '&:before': { display: 'none' } }}>
      <AccordionSummary
        expandIcon={<ExpandMoreIcon />}
        sx={{
          px: 2,
          minHeight: 32,
          '&.Mui-expanded': { minHeight: 32 },
          '& .MuiAccordionSummary-content': { my: 0 },
          '& .MuiAccordionSummary-content.Mui-expanded': { my: 0 },
        }}
      >
        {typeof title === 'string' ? <Typography variant='subtitle2'>{title}</Typography> : title}
        {onApply && <IconButton size='small' aria-label={`Apply ${title} changes`} title='Apply changes' disabled={applyDisabled} onClick={(event) => { event.stopPropagation(); onApply() }} onKeyDown={(event) => event.stopPropagation()} sx={{ ml: 'auto', mr: 1 }}><CheckIcon fontSize='small' /></IconButton>}
      </AccordionSummary>
      <AccordionDetails sx={{ p: 0 }}>{children}</AccordionDetails>
    </Accordion>
  )
}

export default ConfigSection
