import { useEffect, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { api } from '../lib/api';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from './ui/dialog';

type Action = { slug: string; name: string };
type Toolkit = { slug: string; name: string; noAuth: boolean; managed: boolean; local: boolean };
type App = { slug: string; label: string; state: 'connected' | 'pending'; actions: Array<Action & { toolName: string }> };
type Status = { configured: boolean; apps: App[] };
type Page<T> = { items: T[]; nextCursor: string | null };
const endpoint = '/api/tools/composio';

function post<T>(action: string, app: string, values: object = {}) {
  return api<T>(endpoint + '/' + action, { method: 'POST', body: JSON.stringify({ app, ...values }) });
}

export function ComposioApps() {
  const [status, setStatus] = useState<Status>();
  const [open, setOpen] = useState(false);
  const [manage, setManage] = useState<string>();
  const [choice, setChoice] = useState<Toolkit>();
  const [authConfig, setAuthConfig] = useState('');
  const [link, setLink] = useState<{ slug: string; url: string }>();
  const [search, setSearch] = useState('');
  const [apps, setApps] = useState<Page<Toolkit>>();
  const [actions, setActions] = useState<Page<Action>>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);

  useEffect(() => {
    let live = true;
    void api<Status>(endpoint).then(s => { if (live) setStatus(s); })
      .catch(() => { if (live) setError('Could not load Composio Apps.'); });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    if (!status?.configured || (!open && !manage) || (open && choice)) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ search, ...(manage ? { app: manage } : {}) });
      const path = endpoint + (manage ? '/actions?' : '/catalog?') + params;
      const response = api<Page<Toolkit> | Page<Action>>(path, { signal: controller.signal });
      void response.then(page => {
        if (controller.signal.aborted) return;
        if (manage) setActions(page as Page<Action>);
        else setApps(page as Page<Toolkit>);
      }).catch(() => { if (!controller.signal.aborted) setError('Could not load the Composio catalog.'); });
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [status?.configured, open, manage, choice, search]);

  async function run(action: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try { await action(); }
    catch { setError('Composio could not complete that request. Check the connection and try again.'); }
    finally { pending.current = false; setBusy(false); }
  }
  function changeSearch(value: string) {
    setSearch(value);
    setApps(undefined);
    setActions(undefined);
    setError('');
  }
  function chooseApp(t: Toolkit) {
    setChoice(t); setAuthConfig(''); setError('');
    if (link?.slug !== t.slug) setLink(undefined);
  }
  function nextPage() {
    void run(async () => {
      const params = new URLSearchParams({ search });
      if (manage && actions?.nextCursor) {
        params.set('app', manage); params.set('cursor', actions.nextCursor);
        const page = await api<Page<Action>>(endpoint + '/actions?' + params);
        setActions({ ...page, items: [...actions.items, ...page.items] });
      } else if (!manage && apps?.nextCursor) {
        params.set('cursor', apps.nextCursor);
        const page = await api<Page<Toolkit>>(endpoint + '/catalog?' + params);
        setApps({ ...page, items: [...apps.items, ...page.items] });
      }
    });
  }
  async function verify(slug: string) {
    const current = await post<Status>('verify', slug);
    setStatus(current);
    if (!current.apps.some(a => a.slug === slug && a.state === 'connected')) {
      setError('Sign-in is not complete. Finish in the app’s sign-in tab and check again.');
      return;
    }
    setOpen(false); setLink(undefined); setChoice(undefined);
  }

  return <section aria-label="Composio Apps" className="space-y-2">
    <div className="tools-section-heading">
      <h3>Composio Apps</h3>
      <button type="button" aria-label="Add Composio app" disabled={busy} onClick={() => {
        setManage(undefined); setChoice(undefined); changeSearch(''); setOpen(true);
      }}><Plus size={18} /></button>
    </div>
    {!status?.apps.length && <p>No Composio apps connected.</p>}
    {status?.apps.map(app => <div key={app.slug} className="flex items-center justify-between gap-2">
      <span>{app.label} · {app.state === 'pending' ? 'Sign-in pending' : `Connected · ${app.actions.length} selected actions`}</span>
      <div className="flex gap-2">
        {app.state === 'pending' ?
          <Button type="button" variant="outline" disabled={busy} onClick={() => void run(() => verify(app.slug))}>Check connection</Button> :
          <Button type="button" variant="outline" disabled={busy} onClick={() => {
            setOpen(false); changeSearch(''); setManage(app.slug);
          }}>Choose actions</Button>}
        <Button type="button" variant="outline" disabled={busy} onClick={() => void run(async () => {
          setStatus(await post<Status>('disconnect', app.slug));
          if (link?.slug === app.slug) setLink(undefined);
        })}>Disconnect</Button>
      </div>
    </div>)}
    {error && !open && !manage && <p role="alert">{error}</p>}
    <Dialog open={open || Boolean(manage)} onOpenChange={visible => {
      if (!visible && !busy) { setOpen(false); setManage(undefined); setChoice(undefined); }
    }}>
      <DialogContent>
        <DialogTitle>{manage ? 'Choose Composio actions' : 'Connect Composio App'}</DialogTitle>
        <DialogDescription>Connected apps expose no actions until you select them. Agent Profile permissions still apply.</DialogDescription>
        {!status?.configured ? <p>Set COMPOSIO_API_KEY on the Erneste server in a single-operator deployment.</p> :
          choice && !manage ? <div className="space-y-2">
            <p>{choice.name}</p>
            {choice.local ? <p>This toolkit requires a local runner and cannot be added through Composio’s hosted connector.</p> : <>
              {!choice.noAuth && !choice.managed && <Input aria-label="Composio auth config ID" value={authConfig}
                placeholder="Auth config ID from Composio" onChange={e => setAuthConfig(e.target.value)} />}
              {link?.slug === choice.slug ? <a href={link.url} target="_blank" rel="noopener noreferrer" className="underline">Open sign-in</a> :
                <Button type="button" disabled={busy || (!choice.noAuth && !choice.managed && !authConfig.trim())}
                  onClick={() => void run(async () => {
                    const { url } = await post<{ url: string | null }>('connect', choice.slug,
                      authConfig.trim() ? { authConfig: authConfig.trim() } : {});
                    setStatus(await api<Status>(endpoint));
                    if (url) setLink({ slug: choice.slug, url });
                    else { setOpen(false); setChoice(undefined); }
                  })}>{choice.noAuth ? 'Add app' : 'Connect app'}</Button>}
              {link?.slug === choice.slug && <Button type="button" variant="outline" disabled={busy}
                onClick={() => void run(() => verify(choice.slug))}>Check connection</Button>}
            </>}
            <Button type="button" variant="outline" disabled={busy} onClick={() => setChoice(undefined)}>Back to apps</Button>
          </div> : <>
            <Input aria-label={manage ? 'Search actions' : 'Search Composio apps'} value={search} disabled={busy}
              onChange={e => changeSearch(e.target.value)} placeholder={manage ? 'Search actions…' : 'Search Composio apps…'} />
            <ul className="max-h-64 overflow-auto space-y-1">
              {manage ? actions?.items.map(action => {
                const selected = status.apps.find(a => a.slug === manage)?.actions.some(a => a.slug === action.slug) ?? false;
                return <li key={action.slug}><label className="flex items-center gap-2">
                  <input type="checkbox" checked={selected} disabled={busy} onChange={e => {
                    const checked = e.target.checked;
                    void run(async () => setStatus(await post<Status>('select', manage, { action: action.slug, selected: checked })));
                  }} />
                  <span>{action.name}</span>
                </label></li>;
              }) : apps?.items.map(app => <li key={app.slug}>
                <button type="button" className="text-left w-full p-2" onClick={() => chooseApp(app)}
                  disabled={busy || status.apps.some(a => a.slug === app.slug && a.state === 'connected')}>{app.name}</button>
              </li>)}
            </ul>
            {!(manage ? actions : apps) && !error && <p role="status">Loading…</p>}
            {(manage ? actions : apps)?.items.length === 0 && <p>No matches.</p>}
            {(manage ? actions : apps)?.nextCursor && <Button type="button" variant="outline" disabled={busy} onClick={nextPage}>Load more</Button>}
          </>}
        {error && <p role="alert">{error}</p>}
        <DialogClose asChild><Button type="button" variant="outline" disabled={busy}>Close</Button></DialogClose>
      </DialogContent>
    </Dialog>
  </section>;
}
