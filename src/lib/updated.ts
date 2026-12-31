// After the site is rebuilt, a page that was opened before asks for files that no longer exist. It then has to be loaded again.
const mine = () => document.querySelector<HTMLScriptElement>('script[type=module][src*="/assets/"]')?.getAttribute('src');
/** Loads the page again if the website is newer than it. Settings and the code in the editor are kept in the browser, so nothing is lost */
export async function reloadIfOld(): Promise<boolean> {
  const src = mine();
  if (!src) return false;            // while changing the site with "bun run dev"
  try { const page = await (await fetch('/', {cache: 'no-store'})).text(); if (!page.includes('/assets/') || page.includes(src)) return false; } catch { return false; }
  location.reload();
  return true;
}
// A page or panel whose file is gone
window.addEventListener('vite:preloadError', e => { console.error((e as Event & {payload?: unknown}).payload); void reloadIfOld(); });
