import { type AnchorHTMLAttributes, useSyncExternalStore } from 'react';

const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');
const read = (): string => {
  const p = location.pathname;
  return (p.startsWith(BASE) ? p.slice(BASE.length) : p).replace(/\/+$/, '') || '/';
};
const listeners = new Set<() => void>();
const tell = (): void => { for (const l of listeners) l(); };
addEventListener('popstate', tell);

export const usePath = (): string => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, read);
export function go(path: string, replace = false): void {
  history[replace ? 'replaceState' : 'pushState'](null, '', BASE + path);
  scrollTo(0, 0);
  tell();
}
export function Link({ to, onClick, ...rest }: { to: string } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return <a {...rest} href={BASE + to} onClick={(e) => {
    onClick?.(e);
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    go(to);
  }} />;
}
