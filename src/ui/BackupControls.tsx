import { ChangeEvent, useRef, useState } from 'react';
import { exportBackup } from '../backup/export';
import { importBackup, ImportError } from '../backup/import';
import type { BoardSession } from '../board/session';

const ERROR_MESSAGES: Record<ImportError, string> = {
  malformed: 'That file is not a valid retro backup.',
  'not-a-backup': 'That file is not a valid retro backup.',
  'unsupported-version': 'That backup was made by a newer version of Retro.',
  'wrong-board': 'That backup is for a different board.',
  'wrong-password': 'Wrong password for this backup.',
};

export function BackupControls({ session }: { session: BoardSession }) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const onExport = async () => {
    const { blob, filename } = await exportBackup({
      doc: session.doc,
      slug: session.slug,
      key: session.key,
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const onImportClick = () => {
    setError(null);
    setStatus(null);
    fileInputRef.current?.click();
  };

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const result = await importBackup({
      doc: session.doc,
      slug: session.slug,
      key: session.key,
      bytes,
    });
    if (!result.ok) {
      setError(ERROR_MESSAGES[result.reason]);
    } else {
      setStatus('Backup imported.');
    }
  };

  return (
    <span className="backup-controls">
      <button type="button" onClick={onExport} className="backup-button">
        Export backup
      </button>
      <button type="button" onClick={onImportClick} className="backup-button">
        Import backup
      </button>
      <input
        ref={fileInputRef}
        type="file"
        accept=".retro,application/octet-stream"
        onChange={onFile}
        style={{ display: 'none' }}
        data-testid="import-file-input"
      />
      {error && (
        <span className="backup-error" data-testid="import-error" role="alert">
          {error}
        </span>
      )}
      {status && !error && (
        <span className="backup-status" data-testid="import-status" role="status">
          {status}
        </span>
      )}
    </span>
  );
}
