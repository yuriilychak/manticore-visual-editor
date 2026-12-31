import { type FC } from 'react';
import { useTranslation } from 'react-i18next';

import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Slider, Tooltip, Typography } from '@mui/material';

import { POLYGON_EDITOR_CANVAS_HEIGHT, POLYGON_EDITOR_CANVAS_WIDTH, POLYGON_EDITOR_ZOOM_MAX, POLYGON_EDITOR_ZOOM_MIN, POLYGON_EDITOR_ZOOM_STEP } from '../polygon-editor-dialog/constants';

import { type MeshEditorDialogProps, useMeshEditorDialog } from './use-mesh-editor-dialog';

const MeshEditorDialog: FC<MeshEditorDialogProps> = (props) => {
  const { t } = useTranslation();
  const { canNavigatePolygons, canSubmit, canvasRef, handleClose, handleDoubleClick, handlePointerCancel, handlePointerDown, handlePointerMove, handlePointerUp, saving, selectNextPolygon, selectPreviousPolygon, setZoom, submit, zoom } = useMeshEditorDialog(props);

  return <Dialog disableEscapeKeyDown={saving} fullWidth maxWidth="md" onClose={handleClose} open={props.open}>
    <DialogTitle>{t('details.meshEditorTitle')}</DialogTitle>
    <DialogContent sx={{ overflow: 'hidden' }}>
      <Typography mb={1} variant="body2">{t('details.meshEditorInstructions')}</Typography>
      <canvas
        height={POLYGON_EDITOR_CANVAS_HEIGHT}
        onDoubleClick={handleDoubleClick}
        onPointerCancel={handlePointerCancel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        ref={canvasRef}
        style={{ background: '#222', maxWidth: '100%', touchAction: 'none', width: '100%' }}
        width={POLYGON_EDITOR_CANVAS_WIDTH}
      />
    </DialogContent>
    <DialogActions sx={{ pb: 3, px: 3 }}>
      <Box alignItems="center" display="flex" gap={2} mr="auto">
        {canNavigatePolygons && <Box>
          <Tooltip title={t('details.previousPolygon')}><IconButton aria-label={t('details.previousPolygon')} disabled={saving} onClick={selectPreviousPolygon}><ArrowBackIcon /></IconButton></Tooltip>
          <Tooltip title={t('details.nextPolygon')}><IconButton aria-label={t('details.nextPolygon')} disabled={saving} onClick={selectNextPolygon}><ArrowForwardIcon /></IconButton></Tooltip>
        </Box>}
        <Box alignItems="center" display="flex" gap={2} sx={{ minWidth: 220 }}>
          <Typography variant="body2">{t('details.polygonEditorZoom')}</Typography>
          <Slider aria-label={t('details.polygonEditorZoom')} max={POLYGON_EDITOR_ZOOM_MAX} min={POLYGON_EDITOR_ZOOM_MIN} onChange={(_, value) => setZoom(value as number)} step={POLYGON_EDITOR_ZOOM_STEP} value={zoom} valueLabelDisplay="auto" valueLabelFormat={(value) => `${value}×`} />
        </Box>
      </Box>
      <Button disabled={saving} onClick={props.onClose}>{t('common.cancel')}</Button>
      <Button disabled={saving || !canSubmit} onClick={submit} variant="contained">{t('common.apply')}</Button>
    </DialogActions>
  </Dialog>;
};

export default MeshEditorDialog;
