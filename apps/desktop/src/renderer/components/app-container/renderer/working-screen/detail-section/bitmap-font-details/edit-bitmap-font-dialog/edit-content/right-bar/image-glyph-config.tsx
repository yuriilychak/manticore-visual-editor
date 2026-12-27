import { memo, type FC } from 'react';

import type { ImageListProps } from '../glyph-drafts';
import ImageGlyphList from '../work-space/image-glyph-list';

const ImageGlyphConfig: FC<ImageListProps> = (props) => <ImageGlyphList {...props} />;

export default memo(ImageGlyphConfig);
