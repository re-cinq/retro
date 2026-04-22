import * as Y from 'yjs';
import { getArchives, getMeta } from './doc';

export type ArchiveEntry = {
  retroId: string;
  endedAt: number;
  name: string;
};

export function currentRetroId(doc: Y.Doc): string | undefined {
  const meta = getMeta(doc);
  return meta.get('currentRetroId') as string | undefined;
}

export function ensureCurrentRetroId(doc: Y.Doc): string {
  const meta = getMeta(doc);
  let id = meta.get('currentRetroId') as string | undefined;
  if (!id) {
    id = crypto.randomUUID();
    meta.set('currentRetroId', id);
  }
  return id;
}

export function endRetro(doc: Y.Doc, name = ''): void {
  const meta = getMeta(doc);
  const archives = getArchives(doc);
  const oldRetroId = meta.get('currentRetroId') as string | undefined;
  if (!oldRetroId) return;

  doc.transact(() => {
    const entry = new Y.Map<unknown>();
    entry.set('retroId', oldRetroId);
    entry.set('endedAt', Date.now());
    entry.set('name', name);
    archives.push([entry]);
    meta.set('currentRetroId', crypto.randomUUID());
  });
}

export function readArchives(doc: Y.Doc): ArchiveEntry[] {
  const out: ArchiveEntry[] = [];
  getArchives(doc).forEach((m) => {
    out.push({
      retroId: (m.get('retroId') as string | undefined) ?? '',
      endedAt: (m.get('endedAt') as number | undefined) ?? 0,
      name: (m.get('name') as string | undefined) ?? '',
    });
  });
  return out;
}
