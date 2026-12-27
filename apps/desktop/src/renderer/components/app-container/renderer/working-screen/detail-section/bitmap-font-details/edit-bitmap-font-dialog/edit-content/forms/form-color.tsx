import ColorInput from '@bitmap-font/components/color-input';
import { FunctionComponent } from 'react';
import { useTranslation } from 'react-i18next';

import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';

interface FormColorProps {
  color: string;
  onChange(color: string): void;
}

const FormColor: FunctionComponent<FormColorProps> = (props: FormColorProps) => {
  const { t } = useTranslation();
  const { color, onChange } = props;

  return (
    <Box>
      <Typography variant="body2">{t('bitmapFont.color')}</Typography>
      <ColorInput color={color} onChange={onChange} />
    </Box>
  );
};

export default FormColor;
