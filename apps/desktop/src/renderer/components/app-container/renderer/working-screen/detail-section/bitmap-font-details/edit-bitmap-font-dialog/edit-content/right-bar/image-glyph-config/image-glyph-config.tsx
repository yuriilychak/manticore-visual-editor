import { STYLES } from '@bitmap-font/constants';
import { sectionTitle } from '@bitmap-font/section-title';
import { addImages } from '@bitmap-font/store';
import React, { type FC, memo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import AddIcon from '@mui/icons-material/Add';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import Accordion from '@mui/material/Accordion';
import AccordionDetails from '@mui/material/AccordionDetails';
import AccordionSummary from '@mui/material/AccordionSummary';
import Box from '@mui/material/Box';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';

import type { ImageListProps } from '../../glyph-drafts';

import { ImageGlyphList } from './image-glyph-list';

const ImageGlyphConfig: FC<ImageListProps> = ({ drafts, dispatch }) => {
  const { t } = useTranslation();
  const [isOpen, setOpen] = useState(true);

  const handleLoadFile = (files: FileList) => {
    const list = Array.from(files).filter((file) => /^image\//.test(file.type));
    if (!list.length) {
      return;
    }
    Promise.all(
      list.map((file) =>
        file.arrayBuffer().then((buffer) => {
          const matched = file.name.match(/(\S)\.[a-zA-Z0-9]+$/i);
          return {
            letter: matched ? matched[1] : '',
            fileName: file.name,
            fileType: file.type,
            buffer
          };
        })
      )
    )
      .then((fileList) => {
        addImages(fileList);
      })
      .catch((error) => {
        console.error('Failed to load image files:', error);
      });
  };

  const preventDefault = (event: React.DragEvent) => event.preventDefault();
  const stopPropagation = (event: React.MouseEvent) => event.stopPropagation();
  const handleDrop = (e: React.DragEvent<HTMLElement>): void => {
    e.preventDefault();
    handleLoadFile(e.dataTransfer.files);
  };

  const handleToggleOpen = () => {
    setOpen((o) => !o);
  };
  const handleFilesChange = (e: React.ChangeEvent<HTMLInputElement>): void => {
    if (!e.target.files) {
      return;
    }
    const { files } = e.target;
    handleLoadFile(files);
  };

  return (
    <Box
      onDragEnter={preventDefault}
      onDragOver={preventDefault}
      onDrop={handleDrop}
      sx={{
        display: 'flex',
        position: 'relative'
      }}
    >
      <Accordion
        disableGutters
        square
        sx={{
          width: '100%',
          bgcolor: 'transparent',
          '&:before': { display: 'none' }
        }}
        expanded={isOpen}
        onChange={handleToggleOpen}
        elevation={0}
      >
        <AccordionSummary
          expandIcon={<ExpandMoreIcon sx={STYLES.expandIcon} />}
          sx={{
            px: 2,
            minHeight: 32,
            '&.Mui-expanded': { minHeight: 32 },
            '& .MuiAccordionSummary-content': {
              my: 0,
              alignItems: 'center',
              justifyContent: 'space-between'
            },
            '& .MuiAccordionSummary-content.Mui-expanded': { my: 0 }
          }}
        >
          <Typography variant="subtitle2">{sectionTitle(t, 'imageGlyphList')}</Typography>
          <IconButton
            component="label"
            size="small"
            aria-label={t('bitmapFont.addImages')}
            title={t('bitmapFont.addImages')}
            onClick={stopPropagation}
            sx={{ color: '#fff' }}
          >
            <AddIcon />
            <input hidden type="file" multiple accept="image/*" onChange={handleFilesChange} />
          </IconButton>
        </AccordionSummary>
        <AccordionDetails sx={{ p: 2 }}>
          <ImageGlyphList drafts={drafts} dispatch={dispatch} />
        </AccordionDetails>
      </Accordion>
    </Box>
  );
};
export default memo(ImageGlyphConfig);
