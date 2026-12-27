import type { Theme } from '@mui/material/styles';
import type { SystemStyleObject } from '@mui/system';

type StyleObject = SystemStyleObject<Theme>;

export const SIDEBAR_SECTIONS = {
  fontConfig: ['font', 'glyphs', 'globalMetric'],
  styleConfig: ['fill', 'stroke', 'shadow', 'innerShadow'],
  imageGlyphs: ['imageGlyphList']
} as const;

export const ACTION_IDS = ['cancel', 'applyAll', 'save'] as const;

const sectionIcon = { fontSize: 16 };

export const STYLES = {
  sectionIcon,
  previewRow: { display: 'flex', minHeight: 0, gap: '8px' },
  glyphTextInput: { py: '4px', px: '8px', fontSize: '0.75rem' },
  actionIcon: { ...sectionIcon, m: '2px' },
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
    id: 'blackWhite',
    palette: [
      { offset: 0, color: 'rgba(0,0,0,1)' },
      { offset: 1, color: 'rgba(255,255,255,1)' }
    ]
  },
  {
    id: 'whiteBlack',
    palette: [
      { offset: 0, color: 'rgba(255,255,255,1)' },
      { offset: 1, color: 'rgba(0,0,0,1)' }
    ]
  },
  {
    id: 'rainbow',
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
    id: 'sunset',
    palette: [
      { offset: 0, color: 'rgba(255,94,58,1)' },
      { offset: 0.5, color: 'rgba(255,149,0,1)' },
      { offset: 1, color: 'rgba(255,204,0,1)' }
    ]
  },
  {
    id: 'ocean',
    palette: [
      { offset: 0, color: 'rgba(0,50,100,1)' },
      { offset: 0.5, color: 'rgba(0,150,200,1)' },
      { offset: 1, color: 'rgba(0,220,220,1)' }
    ]
  },
  {
    id: 'fire',
    palette: [
      { offset: 0, color: 'rgba(180,0,0,1)' },
      { offset: 0.4, color: 'rgba(255,80,0,1)' },
      { offset: 0.7, color: 'rgba(255,180,0,1)' },
      { offset: 1, color: 'rgba(255,240,100,1)' }
    ]
  },
  {
    id: 'metallic',
    palette: [
      { offset: 0, color: 'rgba(100,100,100,1)' },
      { offset: 0.3, color: 'rgba(200,200,200,1)' },
      { offset: 0.5, color: 'rgba(140,140,140,1)' },
      { offset: 0.7, color: 'rgba(220,220,220,1)' },
      { offset: 1, color: 'rgba(120,120,120,1)' }
    ]
  },
  {
    id: 'gold',
    palette: [
      { offset: 0, color: 'rgba(180,130,50,1)' },
      { offset: 0.3, color: 'rgba(255,215,0,1)' },
      { offset: 0.6, color: 'rgba(255,235,140,1)' },
      { offset: 1, color: 'rgba(200,160,60,1)' }
    ]
  },
  {
    id: 'neon',
    palette: [
      { offset: 0, color: 'rgba(255,0,255,1)' },
      { offset: 0.33, color: 'rgba(0,255,255,1)' },
      { offset: 0.66, color: 'rgba(0,255,0,1)' },
      { offset: 1, color: 'rgba(255,0,128,1)' }
    ]
  },
  {
    id: 'sky',
    palette: [
      { offset: 0, color: 'rgba(30,100,200,1)' },
      { offset: 0.5, color: 'rgba(100,180,255,1)' },
      { offset: 1, color: 'rgba(200,230,255,1)' }
    ]
  }
] as const;
