import React, { Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { installDemoFetchInterceptor } from './lib/demo-mode';
import './style.css';

installDemoFetchInterceptor();

const MetadesignApp = React.lazy(() => import('./metadesign/MetadesignApp'));

function Root() {
  const isMetadesignRoute =
    typeof window !== 'undefined' &&
    (window.location.pathname === '/metadesign' ||
      window.location.pathname.startsWith('/metadesign/'));

  if (isMetadesignRoute) {
    const enabled =
      import.meta.env.DEV || import.meta.env.VITE_ENABLE_METADESIGN === 'true';

    if (!enabled) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[var(--bg)] text-[var(--text)]">
          <div className="text-center">
            <p className="font-mono text-xs uppercase tracking-widest text-[var(--muted)]">
              404
            </p>
            <h1 className="mt-2 text-lg font-medium">Not Found</h1>
          </div>
        </div>
      );
    }

    return (
      <Suspense
        fallback={
          <div className="flex min-h-screen items-center justify-center bg-[var(--bg)] text-xs text-[var(--muted)]">
            Loading Metadesign…
          </div>
        }
      >
        <MetadesignApp />
      </Suspense>
    );
  }

  return <App />;
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>,
);
