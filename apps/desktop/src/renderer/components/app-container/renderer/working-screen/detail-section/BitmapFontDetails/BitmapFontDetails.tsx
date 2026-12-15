import type { ProjectContent } from '@manticore/project/types';
import { AssetType } from '@manticore/project/types';
import { type FC, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Box, Button, Dialog, DialogContent, DialogTitle, IconButton, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';

import { useProjectStructure } from '../../../../ProjectStructureContext';
import { FolderBundleDetails } from '../FolderBundleDetails';

const BitmapFontDetails: FC<{ item: ProjectContent }> = ({ item }) => {
  const { t } = useTranslation();
  const { childrenIdsByParentId, contentById, projectPath } = useProjectStructure();
  const [editorOpen, setEditorOpen] = useState(false);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const closingRef = useRef(false);

  useEffect(() => {
    const receiveSave = (event: MessageEvent) => {
      if (event.source !== frameRef.current?.contentWindow || event.data?.type !== 'manticore:bitmap-font-save') return;
      const data = event.data.data;
      if (!(data instanceof Uint8Array)) return;
      void window.manticore?.saveBitmapFontData?.(projectPath, item.id, data).then(() => {
        if (closingRef.current) {
          closingRef.current = false;
          setEditorOpen(false);
        }
      }).catch(console.error);
    };
    window.addEventListener('message', receiveSave);
    return () => window.removeEventListener('message', receiveSave);
  }, [item.id, projectPath]);

  const closeEditor = () => {
    if (!window.manticore?.saveBitmapFontData || !frameRef.current?.contentWindow) {
      setEditorOpen(false);
      return;
    }
    closingRef.current = true;
    frameRef.current.contentWindow.postMessage({ type: 'manticore:bitmap-font-save-request' }, '*');
  };

  const loadEditorFonts = async (frame: HTMLIFrameElement) => {
    const loadFontSource = window.manticore?.loadFontSource;
    const fontIds = (childrenIdsByParentId[item.id] ?? []).filter((id) => contentById[id]?.type === AssetType.Font);
    const fonts = loadFontSource
      ? await Promise.all(fontIds.map(async (id) => ({ name: contentById[id].name, buffer: await loadFontSource(projectPath, id) })))
      : [];
    const data = await window.manticore?.loadBitmapFontData?.(projectPath, item.id) ?? null;
    frame.contentWindow?.postMessage({ type: 'manticore:bitmap-fonts', name: item.name, fonts, data }, '*');
  };

  return (
    <Box display="flex" flexDirection="column" gap={2} mt={2}>
      <Box
        aria-label={t('details.bitmapFontPreview')}
        bgcolor="action.hover"
        display="flex"
        flexDirection="column"
        gap={1}
        minHeight={132}
        p={2}
        role="region"
      >
        <Typography component="h3" variant="body2">{t('details.bitmapFontPreview')}</Typography>
        <Typography color="text.secondary" variant="body2">
          {t('details.bitmapFontPreviewUnavailable')}
        </Typography>
        <Box mt="auto">
          <Button onClick={() => setEditorOpen(true)} size="small" variant="outlined">
            {t('common.edit')}
          </Button>
        </Box>
      </Box>
      <FolderBundleDetails item={item} />
      <Dialog fullScreen onClose={closeEditor} open={editorOpen}>
        <DialogTitle sx={{ alignItems: 'center', display: 'flex', justifyContent: 'space-between' }}>
          {item.name}
          <IconButton aria-label={t('common.close')} onClick={closeEditor}><CloseIcon /></IconButton>
        </DialogTitle>
        <DialogContent sx={{ display: 'flex', overflow: 'hidden', p: '0 !important' }}>
          {editorOpen && <iframe onLoad={(event) => { void loadEditorFonts(event.currentTarget); }} ref={frameRef} src="./bitmap-font-editor/index.html" style={{ border: 0, flex: 1, height: '100%', width: '100%' }} title={item.name} />}
        </DialogContent>
      </Dialog>
    </Box>
  );
};

export default BitmapFontDetails;
