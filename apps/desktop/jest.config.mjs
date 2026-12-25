/** @type {import('jest').Config} */
export default {
  clearMocks: true,
  collectCoverageFrom: ['src/renderer/components/**/*.{ts,tsx}', '!src/renderer/components/**/index.ts'],
  coverageDirectory: 'coverage',
  setupFilesAfterEnv: ['<rootDir>/src/renderer/setupTests.ts'],
  moduleNameMapper: {
    '^src/engine$': '<rootDir>/src/renderer/__mocks__/engine.ts',
    '^\\./workerFactory$': '<rootDir>/src/renderer/__mocks__/fontPool.ts',
    '^atlas-output-pipeline$': '<rootDir>/../../packages/texture/atlas-output-pipeline/src/index.ts',
    '^\\./compositorAsset$': '<rootDir>/src/renderer/__mocks__/compositorAsset.ts',
    '^\\./wasm_asset$': '<rootDir>/src/renderer/__mocks__/maxrectsWasmAsset.ts',
    '^@manticore/project$': '<rootDir>/../../packages/project/src/index.ts',
    '^@manticore/project/(.*)$': '<rootDir>/../../packages/project/src/$1.ts',
    '^@snowb/browser-core$': '<rootDir>/../../packages/bitmap-fonts/browser-core/src/index.ts',
    '^@snowb/font-core$': '<rootDir>/../../packages/bitmap-fonts/font-core/src/index.ts',
    '^@snowb/font-engine$': '<rootDir>/../../packages/bitmap-fonts/font-engine/src/index.ts',
    '^@snowb/project-core$': '<rootDir>/../../packages/bitmap-fonts/project-core/src/index.ts',
    '^@snowb/font-core/ttc$': '<rootDir>/../../packages/bitmap-fonts/font-core/src/ttc.ts',
    '^@snowb/font-engine/(.*)$': '<rootDir>/../../packages/bitmap-fonts/font-engine/src/$1.ts',
    '^@snowb/font-core/normalizeFontSource$':
      '<rootDir>/../../packages/bitmap-fonts/font-core/src/normalizeFontSource.ts',
    '^@snowb/export-core/(glyphGroups|atlasDirectory)$': '<rootDir>/../../packages/bitmap-fonts/export-core/src/$1.ts',
    '^@snowb/font-renderer$': '<rootDir>/../../packages/bitmap-fonts/font-renderer/src/index.ts',
    '^@snowb/export-core/compositor-wasm$': '<rootDir>/../../packages/bitmap-fonts/export-core/src/compositorWasm.ts',
    '^@snowb/export-core/glyph-build-request$':
      '<rootDir>/../../packages/bitmap-fonts/export-core/src/glyphBuildRequest.ts',
    '^@snowb/export-core/packed-glyph-pixels$':
      '<rootDir>/../../packages/bitmap-fonts/export-core/src/packedGlyphPixels.ts',
    '^maxrects-packer/rectangles$': '<rootDir>/../../packages/texture/maxrects-packer/adapter/src/rectangles.ts',
    '^src/(.*)$':
      '<rootDir>/src/renderer/components/app-container/renderer/working-screen/detail-section/BitmapFontDetails/editor/$1',
    '^image-polygonizer$': '<rootDir>/src/renderer/__mocks__/image-polygonizer.ts',
    '^image-polygonizer/alpha-bounds$': '<rootDir>/../../packages/texture/image-polygonizer/adapter/src/alpha-bounds.ts'
  },
  testEnvironment: 'jsdom',
  roots: [
    '<rootDir>',
    '<rootDir>/../../packages/bitmap-fonts/font-core/src/__tests__/jest',
    '<rootDir>/../../packages/bitmap-fonts/font-engine/src/__tests__/jest',
    '<rootDir>/../../packages/bitmap-fonts/font-renderer/src/__tests__/jest'
  ],
  testMatch: [
    '<rootDir>/src/**/__tests__/**/*.test.ts?(x)',
    '<rootDir>/../../packages/bitmap-fonts/{font-core,font-engine,font-renderer}/src/__tests__/jest/*.test.ts'
  ],
  transform: {
    '^.+\\.tsx?$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.test.json' }]
  }
};
