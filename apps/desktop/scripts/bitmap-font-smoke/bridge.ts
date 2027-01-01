export type SmokeBridge = {
  nativeFonts: import('@snowb/font-engine').NativeFonts;
  fixture: () => Promise<{ projectPath: string; id: number }>;
  save: NonNullable<NonNullable<Window['manticore']>['saveBitmapFontGeneration']>;
  read: () => Promise<{ name: string; data: Uint8Array<ArrayBuffer> }[]>;
};
