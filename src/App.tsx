import {lazy, Suspense, useEffect, useState} from 'react';
import {MotionConfig} from 'motion/react';
import {Toaster} from 'sonner';
import {Redirect, Route, Switch} from 'wouter';
import {loadList} from '@/lib/data';
import {useStore} from '@/lib/store';
import {Alerts} from '@/pages/Alerts';
import {Home} from '@/pages/Home';
import {PaperPage} from '@/pages/Paper';
import {site} from '@/lib/site';
import {chartPath, financialsPath} from '@/parts/Search';
import {Mark, Shell} from '@/parts/Shell';
import {Button, TipProvider} from '@/ui';

const ChartPage = lazy(() => import('@/pages/Chart').then(m => ({default: m.ChartPage}))), Financials = lazy(() => import('@/pages/Financials').then(m => ({default: m.Financials}))), Backtest = lazy(() => import('@/pages/Backtest').then(m => ({default: m.Backtest})));

export function App() {
  const [state, setState] = useState<'wait' | 'ready' | 'failed'>('wait'), {last, theme} = useStore();
  const load = () => { setState('wait'); loadList().then(() => setState('ready'), e => { console.error(e); setState('failed'); }); };
  useEffect(load, []);
  if (state !== 'ready') return <div className="grid h-full place-content-center justify-items-center gap-4 p-6 text-center" role="status"><Mark size={40} />
    {state === 'failed' && <><h1 className="display text-[22px]">The stock data could not be loaded</h1><p className="text-dim">Check that the website is still running, then try again.</p><Button kind="main" onClick={load}>Try again</Button></>}</div>;
  return <MotionConfig reducedMotion="user"><TipProvider delayDuration={400}><Shell><Suspense><Switch>
    <Route path="/" component={Home} />
    <Route path="/chart"><Redirect to={chartPath(last)} replace /></Route>
    <Route path="/chart/:symbol" component={ChartPage} />
    <Route path="/financials"><Redirect to={financialsPath(last)} replace /></Route>
    <Route path="/financials/:symbol" component={Financials} />
    <Route path="/backtest" component={Backtest} />
    <Route path="/alerts" component={Alerts} />
    {!site.guest && <Route path="/paper" component={PaperPage} />}
    <Route><div className="grid h-full place-content-center gap-3 text-center"><h1 className="display text-[22px]">There is no page here</h1><Redirect to="/" replace /></div></Route>
  </Switch></Suspense></Shell><Toaster theme={theme} position="bottom-left" /></TipProvider></MotionConfig>;
}
