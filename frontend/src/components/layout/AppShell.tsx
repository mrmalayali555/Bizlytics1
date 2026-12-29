import { useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  BarChart3,
  Bot,
  Boxes,
  FileSpreadsheet,
  Globe,
  IndianRupee,
  LayoutDashboard,
  Menu,
  Settings,
  ShoppingBasket,
  TrendingUp,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { LanguageCode } from '@contracts/types';
import { setAppLanguage, SUPPORTED_LANGUAGES } from '@/i18n';
import { useAppState } from '@/context/AppStateContext';
import { BottomDrawer } from '@/components/ui';

export function AppShell() {
  const { t, i18n } = useTranslation();
  const { isMockMode, previewMode, setPreviewMode } = useAppState();
  const [moreOpen, setMoreOpen] = useState(false);
  const location = useLocation();

  const navItems = [
    { to: '/overview', label: t('nav.overview'), icon: LayoutDashboard },
    { to: '/inventory', label: t('nav.inventory'), icon: Boxes },
    { to: '/forecast', label: t('nav.forecast'), icon: TrendingUp },
    { to: '/profit', label: t('nav.profit'), icon: IndianRupee },
    { to: '/customers', label: t('nav.customers'), icon: ShoppingBasket },
    { to: '/advisor', label: t('nav.advisor'), icon: Bot },
    { to: '/upload', label: t('nav.upload'), icon: FileSpreadsheet },
    { to: '/settings', label: t('nav.settings'), icon: Settings },
  ];

  const mobileTabs = [
    { to: '/overview', label: t('nav.overview'), icon: LayoutDashboard },
    { to: '/inventory', label: t('nav.inventory'), icon: Boxes },
    { to: '/forecast', label: t('nav.forecast'), icon: TrendingUp },
    { to: '/advisor', label: t('nav.advisor'), icon: Bot },
  ];

  const isMoreActive = ['/profit', '/customers', '/upload', '/settings'].some((r) =>
    location.pathname.startsWith(r)
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Top SaaS Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-3 py-2.5 sm:px-6">
          <Link to="/overview" className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-600 text-white">
              <BarChart3 className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-base font-extrabold tracking-tight text-slate-900">
                  {t('app.name')}
                </span>
                <span
                  className={`hidden rounded px-2 py-0.5 text-[10px] font-bold sm:inline-block ${
                    isMockMode ? 'bg-slate-100 text-slate-700' : 'bg-emerald-100 text-emerald-800'
                  }`}
                >
                  {isMockMode ? t('common.mockMode') : t('common.liveMode')}
                </span>
              </div>
              <p className="truncate text-[11px] text-slate-500">
                Malabar Fresh Mart · Edappally, Kochi
              </p>
            </div>
          </Link>

          <div className="flex items-center gap-2 shrink-0">
            {previewMode !== 'normal' && (
              <button
                type="button"
                onClick={() => setPreviewMode('normal')}
                className="rounded-lg bg-rose-100 px-2.5 py-1 text-xs font-bold text-rose-800"
              >
                State: {previewMode} ×
              </button>
            )}

            <div className="relative flex items-center">
              <Globe className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-500" />
              <select
                aria-label="Language selector"
                value={i18n.language}
                onChange={(e) => setAppLanguage(e.target.value as LanguageCode)}
                className="touch-target rounded-lg border border-slate-200 bg-white pl-7 pr-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:border-slate-300"
              >
                {SUPPORTED_LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.nativeLabel}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </header>

      {/* Main Layout */}
      <div className="mx-auto flex max-w-7xl gap-6 px-3 pb-24 pt-5 sm:px-6 md:pb-12">
        <aside className="hidden w-56 shrink-0 md:block" aria-label="Supermarket navigation">
          <nav className="sticky top-20 space-y-1 rounded-xl border border-slate-200 bg-white p-2 shadow-sm">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    `touch-target flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-semibold transition ${
                      isActive
                        ? 'bg-brand-600 text-white'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`
                  }
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </NavLink>
              );
            })}
          </nav>
        </aside>

        <main className="min-w-0 flex-1">
          <Outlet />
        </main>
      </div>

      {/* Mobile Bottom Nav */}
      <nav
        aria-label="Mobile navigation"
        className="fixed bottom-0 left-0 right-0 z-30 border-t border-slate-200 bg-white md:hidden"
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
                    isActive ? 'text-brand-700' : 'text-slate-500'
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
            onClick={() => setMoreOpen(true)}
            className={`touch-target flex flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-semibold ${
              isMoreActive ? 'text-brand-700' : 'text-slate-500'
            }`}
          >
            <Menu className="h-5 w-5" />
            <span>More</span>
          </button>
        </div>
      </nav>

      <BottomDrawer open={moreOpen} onClose={() => setMoreOpen(false)} title="All Bizlytics Modules">
        <div className="grid grid-cols-2 gap-2.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={() => setMoreOpen(false)}
                className={({ isActive }) =>
                  `touch-target flex items-center gap-2.5 rounded-xl border p-3 text-sm font-semibold ${
                    isActive
                      ? 'border-brand-600 bg-brand-50 text-brand-900'
                      : 'border-slate-200 bg-white text-slate-800'
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0 text-brand-600" />
                <span className="truncate">{item.label}</span>
              </NavLink>
            );
          })}
        </div>
      </BottomDrawer>
    </div>
  );
}
