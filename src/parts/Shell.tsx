import {Bell, CandlestickChart, FlaskConical, House, Landmark, LogIn, LogOut, Moon, NotebookPen, Search, Sun} from 'lucide-react';
import {motion} from 'motion/react';
import {type ReactNode, useLayoutEffect} from 'react';
import {toast} from 'sonner';
import {Link, useLocation} from 'wouter';
import {happened, useAlertFeed, useAlerts} from '@/lib/alerts';
import {price} from '@/lib/format';
import {usePaper, usePaperFeed} from '@/lib/paper';
import {logOut, site} from '@/lib/site';
import {set, useStore} from '@/lib/store';
import {cn} from '@/ui';
import {DemoBar, Login, openLogin} from './Login';
import {chartPath, financialsPath, openSearch, StockSearch} from './Search';

// A later page needs one line here and one <Route> in main.tsx
const Pages = [{path: '/', name: 'Home', icon: House}, {path: '/chart', name: 'Charts', icon: CandlestickChart}, {path: '/financials', name: 'Financials', icon: Landmark}, {path: '/backtest', name: 'Backtest', icon: FlaskConical}, {path: '/alerts', name: 'Alerts', icon: Bell}, {path: '/paper', name: 'Paper', icon: NotebookPen}];

export const Mark = ({size = 30}: {size?: number}) => <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden fill="none" strokeLinecap="round"><path d="M3 6.500h18" stroke="var(--tc)" strokeWidth="2.600" /><path d="M3 17.500h18" stroke="var(--bc)" strokeWidth="2.600" /><path d="M3 12h18" stroke="var(--accent)" strokeWidth="1.800" strokeDasharray="0.500 4" /></svg>;

const item = 'relative isolate flex w-full flex-col items-center gap-1 rounded-2xl py-2 text-[11.5px] font-medium transition-colors';

/** Pages on a slim rail at the left, or along the bottom on a phone */
export function Shell({children}: {children: ReactNode}) {
  const [at, go] = useLocation(), off = useAlerts(s => s.state === 'off' || s.state === 'starting'), paper = usePaper(s => !!s.view), theme = useStore(s => s.theme), last = useStore(s => s.last), here = Pages.findLast(p => at === p.path || at.startsWith(p.path + '/'))?.path;
  usePaperFeed();
  useAlertFeed(e => toast(`${e.symbol} ${happened(e)}`, {description: e.note || undefined, duration: 60_000, icon: <Bell size={16} className="text-accent" />, action: {label: 'Chart', onClick: () => go(chartPath(e.symbol))}}));
  useLayoutEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  return <div className="flex h-full max-md:flex-col-reverse">
    <header className="relative z-30 flex w-[76px] shrink-0 flex-col items-center gap-1 px-2 py-3 max-md:w-full max-md:flex-row max-md:border-t max-md:bg-card max-md:py-1.5">
      <Link href="/" aria-label="GenOne Charts, home" className="mb-3 grid justify-items-center gap-1.5 rounded-2xl p-1.5 text-center text-[12px] leading-[1.15] font-semibold max-md:hidden"><Mark /><span>GenOne<br />Charts</span></Link>
      <nav aria-label="Pages" className="flex w-full flex-col gap-1.5 max-md:flex-[3] max-md:flex-row">{Pages.filter(p => p.path === '/alerts' ? !off : p.path !== '/paper' || paper).map(({path, name, icon: Icon}) => <Link key={path} href={path === '/chart' ? chartPath(last) : path === '/financials' ? financialsPath(last) : path} aria-current={here === path ? 'page' : undefined}
        className={cn(item, here === path ? 'text-text' : 'text-dim hover:text-text')}>
        {here === path && <motion.span layoutId="page" transition={{type: 'spring', duration: 0.4, bounce: 0.15}} className="lit absolute inset-0 -z-10 rounded-2xl border shadow-[inset_0_1px_0_var(--sheen)]" />}
        <Icon size={20} strokeWidth={1.8} className={here === path ? 'text-accent' : ''} />{name}</Link>)}</nav>
      <button type="button" onClick={() => openSearch()} className={cn(item, 'text-dim hover:text-text max-md:flex-1')}><Search size={20} strokeWidth={1.8} />Search</button>
      <span className="flex-1 max-md:hidden" />
      <button type="button" aria-label={theme === 'dark' ? 'Use the light theme' : 'Use the dark theme'} onClick={() => set({theme: theme === 'dark' ? 'light' : 'dark'})} className={cn(item, 'text-dim hover:text-text max-md:flex-1')}>{theme === 'dark' ? <Sun size={20} strokeWidth={1.8} /> : <Moon size={20} strokeWidth={1.8} />}{theme === 'dark' ? 'Light' : 'Dark'}</button>
      {site.guest ? <button type="button" onClick={openLogin} className={cn(item, 'text-dim hover:text-text max-md:hidden')}><LogIn size={20} strokeWidth={1.8} />Log in</button>
        : site.session.session && <button type="button" onClick={() => logOut().catch((e: Error) => toast.error(e.message))} className={cn(item, 'text-dim hover:text-text max-md:flex-1')}><LogOut size={20} strokeWidth={1.8} />Log out</button>}
    </header>
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">{site.guest && <DemoBar />}<main className="min-h-0 min-w-0 flex-1">{children}</main></div>
    <StockSearch />{site.guest && <Login />}
  </div>;
}
