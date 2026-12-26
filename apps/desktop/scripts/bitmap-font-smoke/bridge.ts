export type SmokeBridge = {
  fixture: () => Promise<{ projectPath: string; id: number }>;
  save: NonNullable<NonNullable<Window['manticore']>['saveBitmapFontGeneration']>;
  read: () => Promise<{ name: string; data: Uint8Array<ArrayBuffer> }[]>;
};
