const MAGIC = new TextEncoder().encode('retro-canary-v1');

export async function encryptCanary(key: CryptoKey): Promise<Uint8Array> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, MAGIC);
  const out = new Uint8Array(iv.length + ciphertext.byteLength);
  out.set(iv, 0);
  out.set(new Uint8Array(ciphertext), iv.length);
  return out;
}

export async function decryptCanary(key: CryptoKey, bytes: Uint8Array): Promise<boolean> {
  if (bytes.length < 12 + 16) return false;
  const iv = bytes.slice(0, 12);
  const ciphertext = bytes.slice(12);
  try {
    const plain = new Uint8Array(
      await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext),
    );
    if (plain.length !== MAGIC.length) return false;
    for (let i = 0; i < MAGIC.length; i++) {
      if (plain[i] !== MAGIC[i]) return false;
    }
    return true;
  } catch {
    return false;
  }
}
