// Turns the login ID and password into the proof that is sent to the server. It is slow on purpose, which makes guessing expensive, and it
// happens in the browser because the free Cloudflare plan has no time for it. The password itself never leaves the browser.
export const Rounds = 600_000;
export const text64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
export const bytes64 = (s: string) => Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
const encode = (s: string) => new TextEncoder().encode(s);

/** The ID is mixed in, so a wrong ID looks the same as a wrong password */
export async function stretch(id: string, password: string, salt: string, rounds = Rounds): Promise<string> {
  const key = await crypto.subtle.importKey('raw', encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']), own = encode(`${salt}\n${id.normalize('NFKC').trim().toLowerCase()}`);
  return text64(new Uint8Array(await crypto.subtle.deriveBits({name: 'PBKDF2', hash: 'SHA-256', salt: own, iterations: rounds}, key, 256)));
}
