export type EditorPhase = 'loading' | 'ready' | 'saving' | 'failed';

export type SectionProps = { phase: EditorPhase };
