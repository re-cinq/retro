// On-disk format:
//   [4-byte big-endian header length][UTF-8 JSON header][12-byte IV][AES-GCM ciphertext]
//
// The header is plaintext so we can tell whether a file is one of ours, which
// board it belongs to, and refuse mismatches before trying to decrypt. The
// body is encrypted with the board's AES-GCM key so only a holder of the
// password can restore it.

export const BACKUP_MAGIC = 'RETROBAK';
export const BACKUP_VERSION = 1;

export type BackupHeader = {
  magic: typeof BACKUP_MAGIC;
  version: typeof BACKUP_VERSION;
  slug: string;
  exportedAt: number;
};
