import { readFile } from '@snowb/browser-core'
import React, { FunctionComponent, useState } from 'react'
import { addImages, type ImageFileInfo } from 'src/store/legend'

import AddIcon from '@mui/icons-material/Add'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import Accordion from '@mui/material/Accordion'
import AccordionDetails from '@mui/material/AccordionDetails'
import AccordionSummary from '@mui/material/AccordionSummary'
import Box from '@mui/material/Box'
import IconButton from '@mui/material/IconButton'
import Typography from '@mui/material/Typography'

import ImageGlyphList from './ImageGlyphList'

const LayerBox: FunctionComponent = () => {
  const [open, setOpen] = useState(true)

  const handleLoadFile = (files: FileList) => {
    const list = Array.from(files).filter((file) => /^image\//.test(file.type))
    if (!list.length) {
      return
    }
    Promise.all(
      list.map((file) =>
        readFile(file).then((buffer) => {
          if (!buffer || typeof buffer === 'string') {
            return null
          }

          const matched = file.name.match(/(\S)\.[a-zA-Z0-9]+$/i)
          return {
            letter: matched ? matched[1] : '',
            fileName: file.name,
            fileType: file.type,
            buffer,
          }
        }),
      ),
    )
      .then((fileList) => {
        addImages(fileList.filter((f) => f) as ImageFileInfo[])
      })
      .catch((error) => {
        console.error('Failed to load image files:', error)
      })
  }

  const handleDrop = (e: React.DragEvent<HTMLElement>): void => {
    e.preventDefault()
    handleLoadFile(e.dataTransfer.files)
  }

  const handleToggleOpen = () => {
    setOpen((o) => !o)
  }
  const handleFilesChange = (e: React.ChangeEvent<HTMLInputElement>): void => {
    if (!e.target.files) {
      return
    }
    const { files } = e.target
    handleLoadFile(files)
  }

  return (
    <Box
      onDragEnter={(e) => e.preventDefault()}
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleDrop}
      sx={{
        display: 'flex',
        position: 'relative',
      }}
    >
      <Accordion
        disableGutters
        square
        sx={{
          width: '100%',
          bgcolor: 'transparent',
          '&:before': { display: 'none' },
        }}
        expanded={open}
        onChange={handleToggleOpen}
        elevation={0}
      >
        <AccordionSummary
          expandIcon={<ExpandMoreIcon />}
          sx={{
            px: 2,
            minHeight: 32,
            '&.Mui-expanded': { minHeight: 32 },
            '& .MuiAccordionSummary-content': {
              my: 0,
              alignItems: 'center',
              justifyContent: 'space-between',
            },
            '& .MuiAccordionSummary-content.Mui-expanded': { my: 0 },
          }}
        >
          <Typography variant='subtitle2'>Image Glyph List</Typography>
          <IconButton
            component='label'
            size='small'
            aria-label='Add images'
            title='Add images'
            onClick={(event) => event.stopPropagation()}
            sx={{ color: '#fff' }}
          >
            <AddIcon />
            <input
              hidden
              type='file'
              multiple
              accept='image/*'
              onChange={handleFilesChange}
            />
          </IconButton>
        </AccordionSummary>
        <AccordionDetails
          sx={{ p: 2 }}
        >
          <ImageGlyphList />
        </AccordionDetails>
      </Accordion>
    </Box>
  )
}
export default LayerBox
