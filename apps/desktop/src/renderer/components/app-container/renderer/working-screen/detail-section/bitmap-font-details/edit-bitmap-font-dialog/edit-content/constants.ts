import type { Theme } from '@mui/material/styles';
import type { SystemStyleObject } from '@mui/system';

type StyleObject = SystemStyleObject<Theme>;

export const ACTION_IDS = ['cancel', 'applyAll', 'save'] as const;

export const STYLES = {
  content: {
    display: 'flex',
    flex: 1,
    minHeight: 0,
    overflow: 'hidden',
    gap: 0.5,
    p: '4px 12px !important',
    userSelect: 'none'
  },
  actions: { borderTop: 1, borderColor: 'divider', px: 3, py: 1.5 },
  error: { flex: 1, mr: 2 }
} satisfies Record<string, StyleObject>;
