import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import Accordion from '@mui/material/Accordion'
import AccordionDetails from '@mui/material/AccordionDetails'
import AccordionSummary from '@mui/material/AccordionSummary'
import Typography from '@mui/material/Typography'
import { FunctionComponent, ReactNode } from 'react'

interface ConfigSectionProps {
  title: string | ReactNode
  children: ReactNode
}

const ConfigSection: FunctionComponent<ConfigSectionProps> = ({
  title,
  children,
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
      </AccordionSummary>
      <AccordionDetails sx={{ p: 0 }}>{children}</AccordionDetails>
    </Accordion>
  )
}

export default ConfigSection
