import Dexie from 'dexie';

class BitmapFontDatabase extends Dexie {
  constructor() {
    super('snowb-bmf');

    this.version(1).stores({
      workspaceMeta: 'id',
      projects: 'id, name, lastModified'
    });

    this.version(2).stores({
      workspaceMeta: 'id',
      projects: 'id, name, lastModified',
      gradientPresets: 'id'
    });
  }
}

export const db = new BitmapFontDatabase();
