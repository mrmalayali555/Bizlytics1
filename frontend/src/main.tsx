import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { IS_MOCK_MODE } from '@/api/client';
import { registerSW } from 'virtual:pwa-register';
import { AppStateProvider } from '@/context/AppStateContext';
import '@/i18n';
import './index.css';
import App from './App';

registerSW({ immediate: true });

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    },
  },
});

async function enableMocking() {
  if (!IS_MOCK_MODE) {
    // Unregister any stale MSW worker from earlier mock sessions so it never hijacks live SQLite API calls
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(
        regs
          .filter((r) => r.active?.scriptURL?.includes('mockServiceWorker.js') || r.installing?.scriptURL?.includes('mockServiceWorker.js'))
          .map((r) => r.unregister())
      );
    }
    return;
  }
  const { worker } = await import('./mocks/browser');
  await worker.start({
    onUnhandledRequest: 'bypass',
  });
}

void enableMocking().then(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <AppStateProvider>
          <BrowserRouter>
            <App />
          </BrowserRouter>
        </AppStateProvider>
      </QueryClientProvider>
    </StrictMode>
  );
});
