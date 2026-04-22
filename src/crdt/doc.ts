import * as Y from 'yjs';

export type Column = 'happy' | 'idea' | 'sad' | 'action';

export function createDoc(): Y.Doc {
  return new Y.Doc();
}

export const getItems = (doc: Y.Doc): Y.Map<Y.Map<unknown>> =>
  doc.getMap('items') as Y.Map<Y.Map<unknown>>;

export const getMeta = (doc: Y.Doc): Y.Map<unknown> => doc.getMap('meta');

export const getArchives = (doc: Y.Doc): Y.Array<Y.Map<unknown>> =>
  doc.getArray('archives') as Y.Array<Y.Map<unknown>>;
