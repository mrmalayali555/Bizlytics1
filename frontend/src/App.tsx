import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AppShell } from '@/components/layout/AppShell';
import { ErrorBoundary } from '@/components/ui';
import { useAppState } from '@/context/AppStateContext';
import { LoginPage } from '@/pages/LoginPage';
import { UploadPage } from '@/pages/UploadPage';
import { OverviewPage } from '@/pages/OverviewPage';
import { ProductsPage } from '@/pages/ProductsPage';
import { InventoryPage } from '@/pages/InventoryPage';
import { SalesPage } from '@/pages/SalesPage';
import { SuppliersPage } from '@/pages/SuppliersPage';
import { ForecastPage } from '@/pages/ForecastPage';
import { ProfitPage } from '@/pages/ProfitPage';
import { CustomersPage } from '@/pages/CustomersPage';
import { AdvisorPage } from '@/pages/AdvisorPage';
import { SettingsPage } from '@/pages/SettingsPage';

function RequireAuth({ children }: { children: React.ReactNode }) {
  const { isAuthenticated } = useAppState();
  const location = useLocation();
  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  return <>{children}</>;
}

export function App() {
  const { isAuthenticated } = useAppState();

  return (
    <ErrorBoundary>
      <Routes>
      <Route path="/" element={<Navigate to={isAuthenticated ? '/overview' : '/login'} replace />} />
      <Route path="/login" element={<LoginPage />} />

      <Route
        element={
          <RequireAuth>
            <AppShell />
          </RequireAuth>
        }
      >
        <Route path="/overview" element={<OverviewPage />} />
        <Route path="/products" element={<ProductsPage />} />
        <Route path="/inventory" element={<InventoryPage />} />
        <Route path="/sales" element={<SalesPage />} />
        <Route path="/suppliers" element={<SuppliersPage />} />
        <Route path="/forecast" element={<ForecastPage />} />
        <Route path="/profit" element={<ProfitPage />} />
        <Route path="/customers" element={<CustomersPage />} />
        <Route path="/advisor" element={<AdvisorPage />} />
        <Route path="/upload" element={<UploadPage />} />
        <Route path="/settings" element={<SettingsPage />} />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </ErrorBoundary>
  );
}

export default App;
