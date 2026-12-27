export type EditorPhase = 'loading' | 'ready' | 'saving' | 'failed';

export type SectionProps = { phase: EditorPhase };

export type FieldProps<T, Id extends string> = {
  id: Id;
  value: T;
  onChange: (value: T, id: Id) => void;
};
