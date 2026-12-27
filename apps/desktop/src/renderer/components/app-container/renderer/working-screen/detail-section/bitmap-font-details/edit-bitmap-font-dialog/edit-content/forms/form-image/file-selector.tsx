import { SWATCH_CHECKERBOARD } from '@bitmap-font/checkerboard';
import React, { FunctionComponent } from 'react';
import { useTranslation } from 'react-i18next';

import Box from '@mui/material/Box';

interface FileSelectorProps {
  src: string;
  onChange(image: ArrayBuffer): void;
}

const FileSelector: FunctionComponent<FileSelectorProps> = (props: FileSelectorProps) => {
  const { t } = useTranslation();
  const { src, onChange } = props;

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>): void => {
    if (!e.target.files) return;
    if (e.target.files.length > 0) {
      e.target.files[0]
        .arrayBuffer()
        .then(onChange)
        .catch((error) => {
          console.error('Failed to read file:', error);
        });
    }
  };

  return (
    <Box
      component="label"
      title={t('bitmapFont.selectPattern')}
      sx={{
        width: 60,
        height: 60,
        flex: '0 0 auto',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        position: 'relative',
        border: '1px solid',
        borderColor: 'primary.main',
        cursor: 'pointer',
        ...SWATCH_CHECKERBOARD
      }}
    >
      <input aria-label={t('bitmapFont.selectPattern')} hidden type="file" accept="image/*" onChange={handleChange} />
      <img
        style={{
          maxWidth: '100%',
          maxHeight: '100%',
          pointerEvents: 'none'
        }}
        src={src}
        alt=""
      />
    </Box>
  );
};

export default FileSelector;
