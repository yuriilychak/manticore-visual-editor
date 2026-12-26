import { type FC } from 'react';
import { useTranslation } from 'react-i18next';

import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Slider, Typography } from '@mui/material';

import PolygonActionButton from './polygon-action-button';
import { POLYGON_ACTION_ORDER, POLYGON_EDITOR_CANVAS_HEIGHT, POLYGON_EDITOR_CANVAS_WIDTH, POLYGON_EDITOR_ZOOM_MAX, POLYGON_EDITOR_ZOOM_MIN, POLYGON_EDITOR_ZOOM_STEP } from './constants';
import { type PolygonActionId } from './types';
import { type PolygonEditorDialogProps, usePolygonEditorDialog } from './use-polygon-editor-dialog';

const PolygonEditorDialog: FC<PolygonEditorDialogProps> = (props) => {
  const { t } = useTranslation();
  const { canSubmit, canNavigatePolygons, canvasRef, deletePolygon, handleClose, handleDoubleClick, handlePointerDown, handlePointerMove, handlePointerUp, saving, selectNextPolygon, selectPreviousPolygon, setZoom, submit, zoom } = usePolygonEditorDialog(props);
  const handlePolygonAction = (id: PolygonActionId) => ({ delete: deletePolygon, next: selectNextPolygon, previous: selectPreviousPolygon })[id]();

  return <Dialog disableEscapeKeyDown={saving} fullWidth maxWidth="md" onClose={handleClose} open={props.open}>
    <DialogTitle>{t('details.polygonEditorTitle')}</DialogTitle>
    <DialogContent sx={{ overflow: 'hidden' }}>
      <Typography mb={1} variant="body2">{t('details.polygonEditorInstructions')}</Typography>
      <canvas
        height={POLYGON_EDITOR_CANVAS_HEIGHT}
        onDoubleClick={handleDoubleClick}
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
        {POLYGON_ACTION_ORDER.map((id) => <PolygonActionButton
          disabled={saving || !canNavigatePolygons}
          id={id}
          key={id}
          onAction={handlePolygonAction}
        />)}
        <Box alignItems="center" display="flex" gap={2} sx={{ minWidth: 220 }}>
          <Typography variant="body2">{t('details.polygonEditorZoom')}</Typography>
          <Slider
            aria-label={t('details.polygonEditorZoom')}
            max={POLYGON_EDITOR_ZOOM_MAX}
            min={POLYGON_EDITOR_ZOOM_MIN}
            onChange={(_, value) => setZoom(value as number)}
            step={POLYGON_EDITOR_ZOOM_STEP}
            value={zoom}
            valueLabelDisplay="auto"
            valueLabelFormat={(value) => `${value}×`}
          />
        </Box>
      </Box>
      <Button disabled={saving} onClick={props.onClose}>{t('common.cancel')}</Button>
      <Button disabled={saving || !canSubmit} onClick={submit} variant="contained">{t('common.apply')}</Button>
    </DialogActions>
  </Dialog>;
};

export default PolygonEditorDialog;
