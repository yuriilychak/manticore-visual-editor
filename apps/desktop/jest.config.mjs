/** @type {import('jest').Config} */
export default {
  clearMocks: true,
  collectCoverageFrom: ['src/renderer/components/**/*.{ts,tsx}', '!src/renderer/components/**/index.ts'],
  coverageDirectory: 'coverage',
  setupFilesAfterEnv: ['<rootDir>/src/renderer/setupTests.ts'],
  moduleNameMapper: {
    '^(\\.{1,2}/.*)\\.js$': '$1',
    '^@manticore/project$': '<rootDir>/../../packages/project/src/index.ts',
    '^@manticore/project/(.*)$': '<rootDir>/../../packages/project/src/$1.ts',
    '^@snowb/browser-core$': '<rootDir>/../../packages/bitmap-fonts/browser-core/src/index.ts',
    '^@snowb/project-codec$': '<rootDir>/../../packages/bitmap-fonts/project-codec/src/index.ts',
    '^@snowb/font-core$': '<rootDir>/../../packages/bitmap-fonts/font-core/src/index.ts',
    '^@snowb/font-core/ttc$': '<rootDir>/../../packages/bitmap-fonts/font-core/src/ttc.ts',
    '^@snowb/font-renderer$': '<rootDir>/../../packages/bitmap-fonts/font-renderer/src/index.ts',
    '^maxrects-packer/rectangles$': '<rootDir>/../../packages/texture/maxrects-packer/adapter/src/rectangles.ts',
    '^src/(.*)$': '<rootDir>/src/renderer/components/app-container/renderer/working-screen/detail-section/BitmapFontDetails/editor/$1',
    '^image-polygonizer$': '<rootDir>/src/renderer/__mocks__/image-polygonizer.ts',
    '^image-polygonizer/alpha-bounds$': '<rootDir>/../../packages/texture/image-polygonizer/adapter/src/alpha-bounds.ts'
  },
  testEnvironment: 'jsdom',
  testMatch: ['<rootDir>/src/**/__tests__/**/*.test.ts?(x)'],
  transform: {
    '^.+\\.tsx?$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.test.json' }]
  }
};
