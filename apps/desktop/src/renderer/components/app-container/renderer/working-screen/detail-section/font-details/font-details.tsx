import type { ProjectFontInfo } from '@manticore/project';
import type { ProjectContent } from '@manticore/project/types';
import { type FC, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Box, CircularProgress, Typography, useTheme } from '@mui/material';

import { useProjectStructure } from '../../../../project-structure-context';

import { CHECKER_SIZE, PREVIEW_PADDING, PREVIEW_SIZE } from '../image-details/image-preview/constants';

type LoadedDetails = { id: number; projectPath: string; info: ProjectFontInfo; previewUrl: string };

const FontStatRow: FC<{ label: string; value: string }> = ({ label, value }) => (
  <Box component="div" display="flex" gap={2}>
    <Typography color="text.secondary" component="dt" flex={1} minWidth={0} variant="body2">{label}</Typography>
    <Typography component="dd" m={0} textAlign="right" variant="body2">{value}</Typography>
  </Box>
);

const FontDetails: FC<{ item: ProjectContent }> = ({ item }) => {
  const { t } = useTranslation();
  const theme = useTheme();
  const { projectPath } = useProjectStructure();
  const [loaded, setLoaded] = useState<LoadedDetails | null>(null);
  const [failedKey, setFailedKey] = useState('');
  const details = loaded?.id === item.id && loaded.projectPath === projectPath ? loaded : null;
  const currentKey = `${projectPath}:${item.id}`;
  const failed = !window.manticore?.loadFontDetails || failedKey === currentKey;

  useEffect(() => {
    let active = true;
    let previewUrl: string | undefined;
    const load = window.manticore?.loadFontDetails;
    if (load) {
      void load(projectPath, item.id)
        .then(({ info, preview }) => {
          if (!active) return;
          previewUrl = URL.createObjectURL(new Blob([preview], { type: 'image/png' }));
          setLoaded({ id: item.id, projectPath, info, previewUrl });
        })
        .catch(() => { if (active) setFailedKey(currentKey); });
    }
    return () => {
      active = false;
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [currentKey, item.id, projectPath]);

  const supportedCharacters = details?.info.codePointRanges.reduce((sum, [start, end]) => sum + end - start + 1, 0) ?? 0;
  const blocks = details?.info.unicodeBlocks.filter(({ glyphCount }) => glyphCount > 0) ?? [];
  const otherCharacters = supportedCharacters - blocks.reduce((sum, { glyphCount }) => sum + glyphCount, 0);

  return (
    <Box display="flex" flexDirection="column" gap={2} mt={2}>
      <Box
        aria-label={t('details.fontPreview')}
        height={PREVIEW_SIZE + PREVIEW_PADDING}
        sx={{
          backgroundColor: theme.palette.background.default,
          backgroundImage: `conic-gradient(${theme.palette.background.default} 25%, ${theme.palette.background.paper} 0 50%, ${theme.palette.background.default} 0 75%, ${theme.palette.background.paper} 0)`,
          backgroundSize: `${CHECKER_SIZE * 2}px ${CHECKER_SIZE * 2}px`,
          display: 'grid',
          placeItems: 'center',
          width: '100%'
        }}
      >
        {details
          ? <Box alt={item.name} component="img" src={details.previewUrl} sx={{ display: 'block', height: PREVIEW_SIZE, maxWidth: '100%', objectFit: 'contain', width: PREVIEW_SIZE }} />
          : failed
            ? <Typography color="text.secondary" variant="body2">{t('details.previewUnavailable')}</Typography>
            : <CircularProgress size={24} />}
      </Box>
      {details && (
        <Box display="flex" flexDirection="column" gap={2}>
          <Box component="dl" display="flex" flexDirection="column" gap={0.5} m={0}>
            <FontStatRow label={t('details.fontFamily')} value={details.info.familyName} />
            <FontStatRow label={t('details.fontStyle')} value={details.info.subfamilyName} />
            <FontStatRow label={t('details.fontGlyphs')} value={details.info.glyphCount.toLocaleString()} />
            <FontStatRow label={t('details.fontCharacters')} value={supportedCharacters.toLocaleString()} />
          </Box>
          <Box>
            <Typography component="h3" gutterBottom variant="subtitle2">{t('details.fontCharacterSets')}</Typography>
            <Box component="dl" display="flex" flexDirection="column" gap={0.5} m={0}>
              {blocks.map(({ name, glyphCount }) => (
                <FontStatRow key={name} label={name} value={glyphCount.toLocaleString()} />
              ))}
              {otherCharacters > 0 && (
                <FontStatRow label={t('details.fontOtherCharacters')} value={otherCharacters.toLocaleString()} />
              )}
            </Box>
          </Box>
        </Box>
      )}
    </Box>
  );
};

export default FontDetails;
