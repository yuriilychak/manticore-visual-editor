import { expect, jest, test } from '@jest/globals';
import { render } from '@testing-library/react';

import ProjectProvider from '../project-provider';
import {
  type ProjectStructureContextValue,
  useProjectContent,
  useProjectPath,
  useProjectSelection
} from '../project-structure-context';

test('selection changes leave content and path subscribers untouched', () => {
  const pathRender = jest.fn();
  const contentRender = jest.fn();
  const selectionRender = jest.fn();
  const PathReader = () => {
    pathRender(useProjectPath());
    return null;
  };
  const ContentReader = () => {
    contentRender(useProjectContent());
    return null;
  };
  const SelectionReader = () => {
    selectionRender(useProjectSelection());
    return null;
  };
  const children = (
    <>
      <PathReader />
      <ContentReader />
      <SelectionReader />
    </>
  );
  const value: ProjectStructureContextValue = {
    projectPath: '/project',
    projectName: 'Project',
    childrenIdsByParentId: {},
    contentById: {},
    expandedItemIds: new Set(),
    selection: [],
    isPasting: false,
    visibleProjectItems: [],
    onAction: async () => undefined
  };
  const { rerender } = render(<ProjectProvider value={value}>{children}</ProjectProvider>);
  rerender(<ProjectProvider value={{ ...value, selection: [2] }}>{children}</ProjectProvider>);
  expect(pathRender).toHaveBeenCalledTimes(1);
  expect(contentRender).toHaveBeenCalledTimes(1);
  expect(selectionRender).toHaveBeenCalledTimes(2);
  expect(selectionRender).toHaveBeenLastCalledWith([2]);
});
