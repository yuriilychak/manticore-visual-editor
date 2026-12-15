export type ProjectFontInfo = {
  version: number;
  familyName: string;
  subfamilyName: string;
  postscriptName: string;
  glyphCount: number;
  codePointRanges: [number, number][];
  unicodeBlocks: { name: string; glyphCount: number }[];
};

export type ProjectFontDetails = {
  info: ProjectFontInfo;
  preview: ArrayBuffer;
};
