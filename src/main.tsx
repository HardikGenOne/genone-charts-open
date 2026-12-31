import './styles.css';
import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {openSite} from '@/lib/site';
import '@/lib/updated';

// First who is asking, and only then the rest: a guest's settings are kept under other names, and those are read as soon as the pages load
const root = createRoot(document.getElementById('root')!);
async function start() {
  try { await openSite(); const {App} = await import('./App'); root.render(<StrictMode><App /></StrictMode>); }
  catch (e) {
    console.error(e);
    root.render(<div className="grid h-full place-content-center justify-items-center gap-4 p-6 text-center" role="alert"><h1 className="display text-[22px]">The website could not be opened</h1><p className="text-dim">Check your connection, then try again.</p><button type="button" onClick={() => location.reload()} className="h-10 rounded-full bg-button px-5 font-semibold text-button-ink">Try again</button></div>);
  }
}
void start();
