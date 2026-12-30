import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  Boxes,
  FileSpreadsheet,
  Globe,
  Group,
  LayoutDashboard,
  Menu,
  Moon,
  Package2,
  PanelLeftClose,
  PanelLeftOpen,
  ReceiptText,
  Search,
  Settings,
  Sparkles,
  Sun,
  TrendingUp,
  Truck,
  Wallet,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { LanguageCode } from '@contracts/types';
import { setAppLanguage, SUPPORTED_LANGUAGES } from '@/i18n';
import { useAppState } from '@/context/AppStateContext';
import { BottomDrawer, ErrorBoundary } from '@/components/ui';
import { RightAiAgentSidebar } from '@/components/layout/RightAiAgentSidebar';

export function AppShell() {
  const { t, i18n } = useTranslation();
  const { previewMode, setPreviewMode, pendingAgentPrompt } = useAppState();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('bizlytics_theme');
      const isDark = saved === 'dark';
      if (typeof document !== 'undefined') document.documentElement.classList.toggle('dark', isDark);
      return isDark;
    } catch {
      return false;
    }
  });
  const toggleTheme = () => {
    const next = !darkMode;
    setDarkMode(next);
    document.documentElement.classList.toggle('dark', next);
    try {
      localStorage.setItem('bizlytics_theme', next ? 'dark' : 'light');
    } catch {
      // ignore
    }
  };
  const [agentOpen, setAgentOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1280 : true
  );
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    if (pendingAgentPrompt) {
      setAgentOpen(true);
    }
  }, [pendingAgentPrompt]);
  const location = useLocation();
  const navigate = useNavigate();

  const navItems = [
    { to: '/overview', label: t('nav.overview'), title: t('overview.title'), icon: LayoutDashboard },
    { to: '/products', label: t('nav.products'), title: t('nav.products'), icon: Package2 },
    { to: '/inventory', label: t('nav.inventory'), title: t('inventory.title'), icon: Boxes },
    { to: '/sales', label: t('nav.sales'), title: t('nav.sales'), icon: ReceiptText },
    { to: '/suppliers', label: t('nav.suppliers'), title: t('nav.suppliers'), icon: Truck },
    { to: '/profit', label: t('nav.finance'), title: t('profit.title'), icon: Wallet },
    { to: '/customers', label: t('nav.customers'), title: t('customers.title'), icon: Group },
    { to: '/forecast', label: t('nav.forecast'), title: t('forecast.title'), icon: TrendingUp },
    { to: '/advisor', label: t('nav.advisor'), title: t('advisor.title'), icon: Sparkles },
    { to: '/upload', label: t('nav.upload'), title: t('upload.title'), icon: FileSpreadsheet },
  ];

  const activeNav =
    navItems.find((n) => location.pathname.startsWith(n.to)) ||
    (location.pathname.startsWith('/settings')
      ? { label: t('nav.settings'), title: t('settings.title') }
      : navItems[0]);

  const mobileTabs = [
    { to: '/overview', label: t('nav.overview'), icon: LayoutDashboard },
    { to: '/products', label: t('nav.products'), icon: Package2 },
    { to: '/inventory', label: t('nav.inventory'), icon: Boxes },
    { to: '/advisor', label: t('nav.advisor'), icon: Sparkles },
  ];

  const handleGlobalSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    navigate(q ? `/products?q=${encodeURIComponent(q)}` : '/products');
  };

  return (
    <div className="min-h-screen flex bg-surface text-on-surface">
      {/* Desktop Fixed Left Sidebar (240px or 72px collapsed) */}
      <aside
        className={`hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:justify-between border-r border-border bg-surface-card shrink-0 transition-all duration-200 ${
          collapsed ? 'w-[72px]' : 'w-60'
        }`}
      >
        <div className="flex flex-col overflow-y-auto">
          {/* Brand Header */}
          <div className="h-16 px-4 border-b border-border flex items-center justify-between gap-2 shrink-0">
            <Link to="/overview" className="flex items-center gap-2.5 min-w-0">
              <svg width="28" height="28" viewBox="0 0 28 28" fill="none" className="shrink-0" aria-hidden="true">
                <rect width="28" height="28" rx="8" fill="#172554" />
                <path d="M8 18V12M14 18V8M20 18V14" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" />
                <circle cx="20" cy="9" r="2" fill="#0F9D8A" />
              </svg>
              {!collapsed && (
                <span className="text-[15px] font-bold tracking-tight text-primary truncate">
                  BIZLYTICS
                </span>
              )}
            </Link>
            <button
              type="button"
              onClick={() => setCollapsed((c) => !c)}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-text-secondary hover:bg-surface-subtle hover:text-on-surface"
            >
              {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            </button>
          </div>

          {/* Primary Nav */}
          <nav aria-label="Main navigation" className="p-3 flex flex-col gap-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  title={collapsed ? item.label : undefined}
                  className={({ isActive }) =>
                    `flex items-center gap-3 rounded-[10px] px-3 py-2 text-[13px] font-semibold transition-colors ${
                      isActive
                        ? 'bg-primary text-on-primary'
                        : 'text-on-surface-subtle hover:bg-surface-subtle'
                    } ${collapsed ? 'justify-center px-2' : ''}`
                  }
                >
                  <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </NavLink>
              );
            })}
          </nav>
        </div>

        {/* Bottom Settings */}
        <div className="p-3 border-t border-border">
          <NavLink
            to="/settings"
            title={collapsed ? t('nav.settings') : undefined}
            className={({ isActive }) =>
              `flex items-center gap-3 rounded-[10px] px-3 py-2 text-[13px] font-semibold transition-colors ${
                isActive ? 'bg-primary text-on-primary' : 'text-on-surface-subtle hover:bg-surface-subtle'
              } ${collapsed ? 'justify-center px-2' : ''}`
            }
          >
            <Settings className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
            {!collapsed && <span className="truncate">{t('nav.settings')}</span>}
          </NavLink>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Sticky 64px Header */}
        <header className="h-16 bg-surface-card border-b border-border sticky top-0 z-30 px-4 lg:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border text-on-surface hover:bg-surface-subtle"
            >
              <Menu className="h-5 w-5" />
            </button>

            <div className="min-w-0">
              <div className="hidden sm:flex items-center gap-1.5 text-[12px] font-medium text-text-secondary">
                <span>BIZLYTICS</span>
                <span>/</span>
                <span className="text-on-surface truncate">{activeNav.label}</span>
              </div>
              <h1 className="text-[15px] sm:text-[17px] font-semibold text-on-surface truncate leading-tight">
                {activeNav.title}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            {previewMode !== 'normal' && (
              <button
                type="button"
                onClick={() => setPreviewMode('normal')}
                className="rounded-lg bg-error-soft px-2.5 py-1 text-xs font-semibold text-on-error-soft"
              >
                State: {previewMode} ×
              </button>
            )}

            {/* Global Search */}
            <form onSubmit={handleGlobalSearch} className="hidden md:block relative w-52">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-text-secondary" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search SKU, product..."
                className="w-full rounded-lg border border-border bg-surface pl-9 pr-3 py-1.5 text-[13px] text-on-surface placeholder:text-text-secondary focus:border-accent focus:outline-none"
              />
            </form>

            {/* Language Selector */}
            <div className="relative flex items-center">
              <Globe className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-text-secondary" />
              <select
                aria-label="Select language"
                value={i18n.language}
                onChange={(e) => setAppLanguage(e.target.value as LanguageCode)}
                className="h-9 rounded-lg border border-border bg-surface pl-7 pr-2.5 text-[12px] font-medium text-on-surface hover:border-border-strong cursor-pointer"
              >
                {SUPPORTED_LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.nativeLabel}
                  </option>
                ))}
              </select>
            </div>

            {/* Theme Toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
              title={darkMode ? 'Light theme' : 'Dark theme'}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-surface-card text-on-surface-subtle hover:bg-surface-subtle"
            >
              {darkMode ? <Sun className="h-[17px] w-[17px] text-warning" /> : <Moon className="h-[17px] w-[17px]" />}
            </button>

            {/* Alerts Bell */}
            <Link
              to="/inventory?filter=stockout_risk"
              aria-label="Stockout and expiry alerts"
              className="hidden sm:inline-flex relative h-9 w-9 items-center justify-center rounded-lg border border-border bg-surface-card text-on-surface-subtle hover:bg-surface-subtle"
            >
              <Bell className="h-[18px] w-[18px]" />
              <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-error" />
            </Link>

            {/* Right-Side AI Agent Toggle (VS Code style) */}
            <button
              type="button"
              onClick={() => setAgentOpen((v) => !v)}
              aria-pressed={agentOpen}
              className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-[12px] font-semibold transition ${
                agentOpen
                  ? 'border-accent bg-accent text-white'
                  : 'border-border bg-accent-soft text-on-accent-soft hover:border-accent'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">AI Agent</span>
            </button>

            {/* Store Owner Profile */}
            <Link
              to="/settings"
              className="flex items-center gap-2 border-l border-border pl-2.5"
            >
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-[12px] font-semibold text-on-primary">
                AM
              </div>
              <div className="hidden xl:block leading-tight">
                <p className="text-[13px] font-semibold text-on-surface">Anand Menon</p>
                <p className="text-[11px] text-text-secondary">Malabar Fresh Mart</p>
              </div>
            </Link>
          </div>
        </header>

        {/* Workspace */}
        <main className="flex-1 min-w-0 p-4 lg:p-6 pb-24 lg:pb-8 max-w-[1440px] w-full mx-auto">
          <ErrorBoundary resetKey={location.pathname}>
            <Outlet />
          </ErrorBoundary>
        </main>
      </div>

      {/* VS Code-style Right AI Agent Panel */}
      <RightAiAgentSidebar open={agentOpen} onClose={() => setAgentOpen(false)} />

      {/* Mobile Bottom Nav */}
      <nav
        aria-label="Mobile navigation"
        className="fixed bottom-0 left-0 right-0 z-30 border-t border-border bg-surface-card lg:hidden"
      >
        <div className="mx-auto grid max-w-md grid-cols-5">
          {mobileTabs.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `touch-target flex flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-semibold ${
                    isActive ? 'text-accent' : 'text-text-secondary'
                  }`
                }
              >
                <Icon className="h-5 w-5" />
                <span className="truncate max-w-[64px]">{item.label}</span>
              </NavLink>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="touch-target flex flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-semibold text-text-secondary"
          >
            <Menu className="h-5 w-5" />
            <span>More</span>
          </button>
        </div>
      </nav>

      <BottomDrawer open={mobileMenuOpen} onClose={() => setMobileMenuOpen(false)} title="BIZLYTICS Navigation">
        <div className="grid grid-cols-2 gap-2">
          {[...navItems, { to: '/settings', label: t('nav.settings'), title: t('settings.title'), icon: Settings }].map(
            (item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  onClick={() => setMobileMenuOpen(false)}
                  className={({ isActive }) =>
                    `touch-target flex items-center gap-2.5 rounded-xl border p-3 text-[13px] font-semibold ${
                      isActive
                        ? 'border-primary bg-primary text-white'
                        : 'border-border bg-white text-on-surface hover:bg-surface-subtle'
                    }`
                  }
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </NavLink>
              );
            }
          )}
        </div>
      </BottomDrawer>
    </div>
  );
}
