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

export const GRADIENT_PRESETS = [
  {
    name: 'Black → White',
    palette: [
      { offset: 0, color: 'rgba(0,0,0,1)' },
      { offset: 1, color: 'rgba(255,255,255,1)' }
    ]
  },
  {
    name: 'White → Black',
    palette: [
      { offset: 0, color: 'rgba(255,255,255,1)' },
      { offset: 1, color: 'rgba(0,0,0,1)' }
    ]
  },
  {
    name: 'Rainbow',
    palette: [
      { offset: 0, color: 'rgba(255,0,0,1)' },
      { offset: 0.17, color: 'rgba(255,165,0,1)' },
      { offset: 0.33, color: 'rgba(255,255,0,1)' },
      { offset: 0.5, color: 'rgba(0,128,0,1)' },
      { offset: 0.67, color: 'rgba(0,0,255,1)' },
      { offset: 0.83, color: 'rgba(75,0,130,1)' },
      { offset: 1, color: 'rgba(148,0,211,1)' }
    ]
  },
  {
    name: 'Sunset',
    palette: [
      { offset: 0, color: 'rgba(255,94,58,1)' },
      { offset: 0.5, color: 'rgba(255,149,0,1)' },
      { offset: 1, color: 'rgba(255,204,0,1)' }
    ]
  },
  {
    name: 'Ocean',
    palette: [
      { offset: 0, color: 'rgba(0,50,100,1)' },
      { offset: 0.5, color: 'rgba(0,150,200,1)' },
      { offset: 1, color: 'rgba(0,220,220,1)' }
    ]
  },
  {
    name: 'Fire',
    palette: [
      { offset: 0, color: 'rgba(180,0,0,1)' },
      { offset: 0.4, color: 'rgba(255,80,0,1)' },
      { offset: 0.7, color: 'rgba(255,180,0,1)' },
      { offset: 1, color: 'rgba(255,240,100,1)' }
    ]
  },
  {
    name: 'Metallic',
    palette: [
      { offset: 0, color: 'rgba(100,100,100,1)' },
      { offset: 0.3, color: 'rgba(200,200,200,1)' },
      { offset: 0.5, color: 'rgba(140,140,140,1)' },
      { offset: 0.7, color: 'rgba(220,220,220,1)' },
      { offset: 1, color: 'rgba(120,120,120,1)' }
    ]
  },
  {
    name: 'Gold',
    palette: [
      { offset: 0, color: 'rgba(180,130,50,1)' },
      { offset: 0.3, color: 'rgba(255,215,0,1)' },
      { offset: 0.6, color: 'rgba(255,235,140,1)' },
      { offset: 1, color: 'rgba(200,160,60,1)' }
    ]
  },
  {
    name: 'Neon',
    palette: [
      { offset: 0, color: 'rgba(255,0,255,1)' },
      { offset: 0.33, color: 'rgba(0,255,255,1)' },
      { offset: 0.66, color: 'rgba(0,255,0,1)' },
      { offset: 1, color: 'rgba(255,0,128,1)' }
    ]
  },
  {
    name: 'Sky',
    palette: [
      { offset: 0, color: 'rgba(30,100,200,1)' },
      { offset: 0.5, color: 'rgba(100,180,255,1)' },
      { offset: 1, color: 'rgba(200,230,255,1)' }
    ]
  }
] as const;
