import {FlaskConical, LoaderCircle, X} from 'lucide-react';
import {Dialog} from 'radix-ui';
import {type FormEvent, useState} from 'react';
import {create} from 'zustand';
import {logIn, site} from '@/lib/site';
import {Button} from '@/ui';

const useLogin = create<{open: boolean}>(() => ({open: false}));
export const openLogin = () => useLogin.setState({open: true});

/** Above every page a guest sees */
export function DemoBar() {
  return <div role="note" className="mx-2 mt-2 flex shrink-0 items-center gap-3 rounded-2xl border border-signal/40 bg-signal/10 px-4 py-2 text-[13px]">
    <FlaskConical size={16} aria-hidden className="shrink-0 text-signal" /><p className="min-w-0 flex-1"><b className="font-semibold">Demo data.</b> <span className="text-dim">The companies, prices and results here are made up.</span></p>
    <button type="button" onClick={openLogin} className="shrink-0 font-semibold text-accent hover:underline">Owner login</button></div>;
}

export function Login() {
  const {open} = useLogin(), [busy, setBusy] = useState(false), [wrong, setWrong] = useState(''), ready = !!site.session.login;
  const send = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget, data = new FormData(form);
    setBusy(true); setWrong('');
    // After a right one the page loads again, so this stays busy
    logIn(String(data.get('username')), String(data.get('password'))).catch((x: Error) => { setWrong(x.message); setBusy(false); const p = form.elements.namedItem('password') as HTMLInputElement; p.value = ''; p.focus(); });
  };
  const field = 'mt-1 h-11 w-full rounded-xl border bg-raise px-3 text-[15px] outline-none hover:border-dim focus:border-accent';
  return <Dialog.Root open={open} onOpenChange={o => { if (!busy) { useLogin.setState({open: o}); setWrong(''); } }}><Dialog.Portal>
    <Dialog.Overlay className="fixed inset-0 z-40 bg-black/55 backdrop-blur-[2px]" />
    <Dialog.Content className="lit fixed top-1/2 left-1/2 z-50 w-[min(400px,calc(100vw-24px))] -translate-1/2 rounded-3xl border p-6 shadow-lift outline-none">
      <div className="flex items-start justify-between gap-3"><Dialog.Title className="display text-[22px]">Owner login</Dialog.Title><Dialog.Close aria-label="Close" className="-mt-1 -mr-1 grid size-8 place-items-center rounded-full text-dim hover:bg-hover hover:text-text"><X size={17} /></Dialog.Close></div>
      <Dialog.Description className="mt-1.5 text-dim">{ready ? 'For the owner of this site, to see live prices and real results. Everything else works without it.' : 'The login is not set up yet.'}</Dialog.Description>
      {ready && <form onSubmit={send} className="mt-5 space-y-4">
        <label className="block text-dim">Login ID<input name="username" required autoFocus autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={100} className={`${field} text-text`} /></label>
        <label className="block text-dim">Password<input name="password" type="password" required autoComplete="current-password" maxLength={200} className={`${field} text-text`} /></label>
        {wrong && <p role="alert" className="text-down">{wrong}</p>}
        <Button kind="main" type="submit" disabled={busy} className="h-11 w-full justify-center">{busy ? <><LoaderCircle size={16} className="animate-spin" />Checking</> : 'Log in'}</Button>
      </form>}
    </Dialog.Content></Dialog.Portal></Dialog.Root>;
}
