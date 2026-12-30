// AES-GCM for drafts kept in localStorage. The key comes from the server and is never stored.

const PREFIX = 'v1.';

const toBase64 = (bytes: Uint8Array) => {
  let text = '';
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text);
};
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

export function importDraftKey(base64: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', fromBase64(base64), 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function sealDrafts(key: CryptoKey, drafts: unknown[]): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new TextEncoder().encode(JSON.stringify(drafts));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data));
  return `${PREFIX}${toBase64(iv)}.${toBase64(sealed)}`;
}

export const isSealed = (stored: string) => stored.startsWith(PREFIX);

/** Also reads the unencrypted lists saved by older versions. */
export async function openDrafts<T>(key: CryptoKey, stored: string): Promise<T[]> {
  if (!isSealed(stored)) return JSON.parse(stored) as T[];
  const [iv, data] = stored.slice(PREFIX.length).split('.');
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(iv) }, key, fromBase64(data));
  return JSON.parse(new TextDecoder().decode(plain)) as T[];
}
