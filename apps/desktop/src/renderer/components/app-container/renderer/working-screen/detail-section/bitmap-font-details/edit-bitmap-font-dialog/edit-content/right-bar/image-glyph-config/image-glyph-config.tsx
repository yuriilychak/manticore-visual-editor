import SectionHeader from '@bitmap-font/components/section-header';
import { STYLES } from '@bitmap-font/constants';
import { addImages } from '@bitmap-font/store';
import React, { type FC, memo } from 'react';
import { useTranslation } from 'react-i18next';

import AddIcon from '@mui/icons-material/Add';
import Accordion from '@mui/material/Accordion';
import AccordionDetails from '@mui/material/AccordionDetails';
import Box from '@mui/material/Box';
import IconButton from '@mui/material/IconButton';

import type { ImageListProps } from '../../glyph-drafts';

import { ImageGlyphList } from './image-glyph-list';

const ImageGlyphConfig: FC<ImageListProps> = ({ drafts, dispatch }) => {
  const { t } = useTranslation();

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
  const handleDrop = (e: React.DragEvent<HTMLElement>): void => {
    e.preventDefault();
    handleLoadFile(e.dataTransfer.files);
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
        defaultExpanded
        elevation={0}
      >
        <SectionHeader section="imageGlyphList">
          <IconButton
            component="label"
            size="small"
            aria-label={t('bitmapFont.addImages')}
            title={t('bitmapFont.addImages')}
            sx={{ color: '#fff' }}
          >
            <AddIcon sx={STYLES.actionIcon} />
            <input hidden type="file" multiple accept="image/*" onChange={handleFilesChange} />
          </IconButton>
        </SectionHeader>
        <AccordionDetails sx={{ p: 2 }}>
          <ImageGlyphList drafts={drafts} dispatch={dispatch} />
        </AccordionDetails>
      </Accordion>
    </Box>
  );
};
export default memo(ImageGlyphConfig);
