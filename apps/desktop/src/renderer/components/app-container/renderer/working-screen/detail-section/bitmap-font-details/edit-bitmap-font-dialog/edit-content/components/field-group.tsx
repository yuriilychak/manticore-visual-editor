import type { FC, ReactNode, Ref } from 'react';

import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';

interface FieldGroupProps {
  ref?: Ref<HTMLFieldSetElement>;
  title: string;
  actions?: ReactNode;
  children: ReactNode;
}

const FieldGroup: FC<FieldGroupProps> = ({ ref, title, actions, children }) => (
  <Box
    component="fieldset"
    ref={ref}
    sx={{
      display: 'flex',
      flexDirection: 'column',
      flexShrink: 0,
      gap: '8px',
      minWidth: 0,
      m: 0,
      p: '8px',
      border: 1,
      borderColor: 'divider',
      borderRadius: 1
    }}
  >
    <Box
      component="legend"
      sx={{ px: 0.5, maxWidth: '100%', width: actions ? '100%' : 'auto', display: 'flex', alignItems: 'center' }}
    >
      <Typography component="span" variant="body2" noWrap sx={{ flex: 1, minWidth: 0 }}>
        {title}
      </Typography>
      {actions}
    </Box>
    {children}
  </Box>
);

export default FieldGroup;
