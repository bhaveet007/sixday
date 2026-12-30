import { Component, type ReactNode, StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { Diet } from './pages/diet.tsx';
import { Guide } from './pages/guide.tsx';
import { History } from './pages/history.tsx';
import { Progress } from './pages/progress.tsx';
import { Settings } from './pages/settings.tsx';
import { Today } from './pages/today.tsx';
import { Workout } from './pages/workout.tsx';
import { Link, go, usePath } from './router.tsx';
import { load, setUpdate, useStore } from './store.ts';
import { Title } from './ui.tsx';
import './styles.css';

const NAV = [['/', 'Today'], ['/diet', 'Diet'], ['/progress', 'Progress'], ['/guide', 'Guide'], ['/settings', 'Settings']] as const;

let switching = false;
function switchVersion(reg: ServiceWorkerRegistration): void {
  switching = true;
  reg.waiting?.postMessage('switch');
}

function App() {
  const path = usePath();
  const { ready, saveProblem, update } = useStore();
  const page = NAV.find(([to]) => to === path)?.[1] ?? (path === '/workout' ? 'Workout' : 'Workout summary');
  useEffect(() => { document.title = path === '/' ? 'Sixday' : `${page} | Sixday`; }, [path, page]);
  if (!ready) return null;
  const problem = saveProblem && <p className="banner" role="alert">{saveProblem}</p>;
  if (path === '/workout') return <>{problem}<Workout /></>;
  const record = /^\/history\/([\w-]+)$/.exec(path)?.[1];
  return (
    <>
      <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }}>Skip to content</a>
      <div className="top"><Link to="/" className="brand" aria-label="Sixday, go to today">Sixday</Link>
        <nav aria-label="Main">{NAV.map(([to, text]) => <Link key={to} to={to} aria-current={path === to ? 'page' : undefined}>{text}</Link>)}</nav></div>
      {problem}
      {update && <div className="banner" role="status"><span>A new version of Sixday is ready.</span><button type="button" className="line" onClick={() => switchVersion(update)}>Update now</button></div>}
      <main id="main" tabIndex={-1}>
        {path === '/' ? <Today /> : path === '/diet' ? <Diet /> : path === '/progress' ? <Progress /> : path === '/guide' ? <Guide /> : path === '/settings' ? <Settings />
          : record ? <History key={record} id={record} /> : <div className="page"><Title>Page not found</Title><p className="lead"><Link to="/">Go to today’s workout</Link></p></div>}
      </main>
      <footer>Built by <a href="https://bhaveet007.github.io/">Bhaveet Kumar</a></footer>
    </>
  );
}

class Guard extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError(): { failed: boolean } { return { failed: true }; }
  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return <main className="page"><h1>Something went wrong</h1><p className="lead">What you logged is saved in this browser.</p><button type="button" className="big" onClick={() => { go('/', true); location.reload(); }}>Reload Sixday</button></main>;
  }
}

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (switching) location.reload(); });
  addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { updateViaCache: 'none' }).then((reg) => {
      const check = (): void => { if (reg.waiting && navigator.serviceWorker.controller) setUpdate(reg); };
      check();
      reg.addEventListener('updatefound', () => reg.installing?.addEventListener('statechange', check));
      // An installed app can stay open for days, so look again whenever it comes back to the front.
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => undefined); });
    }, () => undefined);
  });
}

void load();
const root = document.getElementById('root');
if (root) createRoot(root).render(<StrictMode><Guard><App /></Guard></StrictMode>);
