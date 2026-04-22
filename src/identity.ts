export function getOrCreateUserId(slug: string): string {
  const key = `retro:userId:${slug}`;
  let v = localStorage.getItem(key);
  if (!v) {
    v = crypto.randomUUID();
    localStorage.setItem(key, v);
  }
  return v;
}
