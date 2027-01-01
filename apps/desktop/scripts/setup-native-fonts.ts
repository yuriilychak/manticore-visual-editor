import { afterAll } from '@jest/globals';
import { bindNativeCompositor } from '@snowb/export-core/compositor';
import { resolve } from 'node:path';

import { NativeTools } from '../../../packages/project/src/native-tools';

const TOOLS = new NativeTools(resolve(__dirname, '../../../native/target/release/manticore-tools'));
bindNativeCompositor(TOOLS.composeFont.bind(TOOLS));
afterAll(() => TOOLS.stop());
