// roomId: derived from slug alone (NOT from the password) so that wrong-password
// users land in the same WebRTC room as legitimate users and can be detected.
// Their y-webrtc payload encryption prevents them from reading any data;
// feature A2 uses their inability to decrypt a broadcast canary as the signal.
//
// bucketKey: derived from slug + rawKey so each password keeps an isolated
// local persistence bucket ("parallel universes" for storage).

const enc = new TextEncoder();

export async function roomId(slug: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(`retro-room:${slug}`));
  return toBase64Url(new Uint8Array(digest));
}

export async function bucketKey(slug: string, rawKey: Uint8Array): Promise<string> {
  const slugBytes = enc.encode(slug);
  const buf = new Uint8Array(slugBytes.length + rawKey.length);
  buf.set(slugBytes, 0);
  buf.set(rawKey, slugBytes.length);
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return `retro:${toBase64Url(new Uint8Array(digest))}`;
}

export function toBase64Url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
