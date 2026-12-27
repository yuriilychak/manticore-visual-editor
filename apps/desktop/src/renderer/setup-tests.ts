import { jest } from '@jest/globals';
import { TextDecoder, TextEncoder } from 'node:util';

import '@testing-library/jest-dom/jest-globals';

Object.defineProperty(globalThis, 'TextEncoder', { configurable: true, value: TextEncoder });
Object.defineProperty(globalThis, 'TextDecoder', { configurable: true, value: TextDecoder });

// Jest runs the editor without Vite's import.meta.env.
jest.mock('@bitmap-font/store/config', () => ({
  DEBUG_CONFIG: { logBatchUpdates: false },
  PERFORMANCE_THRESHOLDS: { BATCH_UPDATE_WARN: 100 }
}));
