import type { PreviewResult } from '@snowb/font-engine';
import React, { type FC, memo } from 'react';

import Box from '@mui/material/Box';

import type { Controls, Selection } from '../reducer';

interface LetterListProps extends Controls, Selection {
  data: PreviewResult['data'];
  drawYOffset: number;
}

const LetterList: FC<LetterListProps> = (props: LetterListProps) => {
  const {
    data: { xOffset, yOffset, list },
    drawYOffset
  } = props;
  const { selectLetter, selectNextLetter, dispatch } = props;

  const handleSelect = (e: React.MouseEvent<HTMLDivElement, MouseEvent>, letter: string, next: string) => {
    e.stopPropagation();
    dispatch({ type: 'select-letter', letter, next });
  };
  return (
    <>
      {/* Items lack unique IDs; letter+index is used since the same letter can appear multiple times */}
      {list.map((item, idx) => {
        const key = `${item.letter}${idx}`;
        const select = (event: React.MouseEvent<HTMLDivElement>) => handleSelect(event, item.letter, item.next);
        return (
          <Box
            aria-hidden
            sx={{
              position: 'absolute',
              width: item.width,
              height: item.height,
              left: `${item.x - xOffset}px`,
              top: `${item.y - yOffset + drawYOffset}px`,
              '&:hover': {
                background: 'rgba(0, 0, 0, 0.2)',
                outline: '1px solid #000'
              },
              ...(item.letter === selectLetter && {
                background: 'rgba(0, 0, 0, 0.2)',
                outline: '1px solid #000'
              }),
              ...(item.letter === selectNextLetter && {
                background: 'rgba(0, 0, 0, 0.1)',
                outline: '1px dashed #666'
              })
            }}
            key={key}
            onClick={select}
          />
        );
      })}
    </>
  );
};

export default memo(LetterList);
