import type { ProjectContent } from '@manticore/project/types';

import type { AnimationData, CharacterData } from '../types';

export type AnimationSettingsSectionProps = {
  animation?: AnimationData; character?: CharacterData; contentById: Readonly<Record<number, ProjectContent>>;
  onSettingChange: (id: string, value: number, frameId: number) => void;
  onFrameSizesLoad: (width: number, height: number) => void; projectPath: string; selectedSpriteIds: ReadonlySet<number>;
};
