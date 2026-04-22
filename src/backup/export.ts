import * as Y from 'yjs';
import { BACKUP_MAGIC, BACKUP_VERSION, BackupHeader } from './format';

export async function exportBackup(params: {
  doc: Y.Doc;
  slug: string;
  key: CryptoKey;
}): Promise<{ blob: Blob; filename: string }> {
  const { doc, slug, key } = params;

  const update = Y.encodeStateAsUpdate(doc);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  // The cast sidesteps a lib.dom.d.ts generic mismatch between Uint8Array
  // variants; at runtime this is a plain Uint8Array.
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, update as BufferSource),
  );

  const header: BackupHeader = {
    magic: BACKUP_MAGIC,
    version: BACKUP_VERSION,
    slug,
    exportedAt: Date.now(),
  };
  const headerBytes = new TextEncoder().encode(JSON.stringify(header));

  const totalLen = 4 + headerBytes.length + iv.length + ciphertext.length;
  const out = new Uint8Array(totalLen);
  const view = new DataView(out.buffer);
  view.setUint32(0, headerBytes.length, false);
  out.set(headerBytes, 4);
  out.set(iv, 4 + headerBytes.length);
  out.set(ciphertext, 4 + headerBytes.length + iv.length);

  const stamp = new Date(header.exportedAt).toISOString().replace(/[:.]/g, '-');
  return {
    blob: new Blob([out], { type: 'application/octet-stream' }),
    filename: `${slug}-${stamp}.retro`,
  };
}
