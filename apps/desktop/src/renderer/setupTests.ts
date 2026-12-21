import { TextDecoder, TextEncoder } from 'node:util';

import '@testing-library/jest-dom/jest-globals';

Object.defineProperty(globalThis, 'TextEncoder', { configurable: true, value: TextEncoder });
Object.defineProperty(globalThis, 'TextDecoder', { configurable: true, value: TextDecoder });
