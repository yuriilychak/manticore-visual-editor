import { AssetType } from '../../../../types';

import { ContentAction, NewContentValidation, OpenNewContent } from '../common';
import { NotificationError, ProjectItemId } from '../constants';
import { notifyUnavailableDesktopApi } from '../helpers';
import type { NewContentContext, NewContentField, NewContentValues } from '../types';

import { ContentStrategyBase } from './ContentStrategyBase';
import { createErrorResult } from './helpers';

export class AtlasFolderStrategy extends ContentStrategyBase {
  readonly fields: readonly NewContentField[] = [{ key: 'name' }];

  constructor() {
    super(AssetType.AtlasFolder);
  }

  async create(
    { name = '' }: NewContentValues,
    projectPath: string,
    { parentId = ProjectItemId.Project }: NewContentContext
  ) {
    if (!projectPath || !window.manticore?.createProjectAtlasFolder) return notifyUnavailableDesktopApi();
    const content = await window.manticore.createProjectAtlasFolder(
      projectPath,
      typeof parentId === 'number' ? parentId : ProjectItemId.Project,
      name.trim()
    );
    return new ContentAction(content.id, 'content-created', content);
  }

  async handle({ action, data, id }: ContentAction, projectPath: string) {
    if (action === 'delete') return this.deleteContent(id, projectPath, data);
    if (action === 'add-folder')
      return new ContentAction(id, 'open-new-content', new OpenNewContent(AssetType.AtlasFolder, { parentId: id }));
    if (!projectPath) return notifyUnavailableDesktopApi();
    if (action === 'move' && typeof data === 'number') {
      if (!window.manticore?.moveProjectContent) return notifyUnavailableDesktopApi();
      try {
        return new ContentAction(
          id,
          'content-updated',
          await window.manticore.moveProjectContent(projectPath, id, data)
        );
      } catch {
        return createErrorResult(id, NotificationError.MoveBundle);
      }
    }
    if (action === 'rename' && typeof data === 'string') {
      if (!window.manticore?.renameProjectAtlasFolder) return notifyUnavailableDesktopApi();
      try {
        return new ContentAction(
          id,
          'content-updated',
          await window.manticore.renameProjectAtlasFolder(projectPath, id, data)
        );
      } catch {
        return createErrorResult(id, NotificationError.RenameBundleFolder);
      }
    }
  }

  async validate({ name = '' }: NewContentValues, siblingNames: readonly string[]): Promise<NewContentValidation> {
    const trimmedName = name.trim(),
      hasDuplicateName = siblingNames.includes(trimmedName);
    return new NewContentValidation(
      hasDuplicateName ? 'name' : '',
      Boolean(trimmedName) && !hasDuplicateName,
      hasDuplicateName ? 'alreadyExists' : ''
    );
  }
}
