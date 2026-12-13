import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { getNotificationsSummary } from '../api/operations';
import { useAuth } from '../auth/AuthContext';
import GlobalSearchModal from '../features/reporting/GlobalSearchModal';
import { RoleBadge, Spinner } from './ui';

interface NavItem {
  label: string;
  icon: ReactNode;
  /** Ruta de la sección (todas las secciones están activas tras SLICE-12). */
  to: string;
  /** Permiso necesario para mostrar y habilitar la sección (RBAC en UI). */
  permission?: string;
}

function Icon({ path }: { path: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-5 w-5 shrink-0"
    >
      <path d={path} />
    </svg>
  );
}

/** Secciones organizadas por los pilares de InvoiceH (IDEA.md). */
const NAV_ITEMS: readonly NavItem[] = [
  { label: 'Estado del Sistema', to: '/', icon: <Icon path="M3 12h4l3-8 4 16 3-8h4" /> },
  {
    label: 'Trabajo Diario',
    to: '/trabajo-diario',
    permission: 'workbench.read',
    icon: <Icon path="M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9" />,
  },
  { label: 'Clientes', to: '/clientes', permission: 'clients.read', icon: <Icon path="M17 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M21 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /> },
  { label: 'Suscripciones', to: '/suscripciones', permission: 'subscriptions.read', icon: <Icon path="M17 1l4 4-4 4M3 11V9a4 4 0 0 1 4-4h14M7 23l-4-4 4-4M21 13v2a4 4 0 0 1-4 4H3" /> },
  { label: 'Facturación', to: '/facturacion', permission: 'invoices.read', icon: <Icon path="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h5" /> },
  { label: 'Comunicaciones', to: '/comunicaciones', permission: 'communications.read', icon: <Icon path="M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM22 6l-10 7L2 6" /> },
  { label: 'Automatización', to: '/automatizacion', permission: 'batch.read', icon: <Icon path="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" /> },
  { label: 'Cobros', to: '/cobros', permission: 'payments.read', icon: <Icon path="M2 7h20v12H2zM2 11h20M6 15h4" /> },
  { label: 'Dashboard', to: '/dashboard', permission: 'dashboard.read', icon: <Icon path="M4 20V10M10 20V4M16 20v-7M22 20H2" /> },
  {
    label: 'Informes',
    to: '/informes',
    permission: 'reports.read',
    icon: <Icon path="M9 17v-6M13 17V7M17 17v-3M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" />,
  },
  {
    label: 'Usuarios',
    to: '/usuarios',
    permission: 'users.read',
    icon: <Icon path="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M19 8v6M22 11h-6" />,
  },
  {
    label: 'Auditoría',
    to: '/auditoria',
    permission: 'audit.read',
    icon: <Icon path="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10zM9 12l2 2 4-4" />,
  },
  {
    label: 'Configuración',
    to: '/configuracion',
    permission: 'governance.config.read',
    icon: <Icon path="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />,
  },
];

function Brand() {
  return (
    <div className="flex items-center gap-3">
      <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-600 text-lg font-bold text-white shadow-sm">
        H
      </span>
      <span className="leading-tight">
        <span className="block text-base font-semibold tracking-tight text-white">InvoiceH</span>
        <span className="block text-xs text-slate-400">TurbineH</span>
      </span>
    </div>
  );
}

function Navigation({ onNavigate }: { onNavigate?: () => void }) {
  const { hasPermission } = useAuth();
  const items = NAV_ITEMS.filter((item) => item.permission === undefined || hasPermission(item.permission));
  return (
    <nav aria-label="Navegación principal" className="flex-1 overflow-y-auto px-3 py-4">
      <ul className="space-y-1">
        {items.map((item) => (
          <li key={item.label}>
            <NavLink
              to={item.to}
              end={item.to === '/'}
              {...(onNavigate === undefined ? {} : { onClick: onNavigate })}
              className={({ isActive }) =>
                [
                  'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500',
                  isActive ? 'bg-brand-700 text-white' : 'text-slate-300 hover:bg-slate-800 hover:text-white',
                ].join(' ')
              }
            >
              {item.icon}
              {item.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Usuario autenticado, rol y botón «Cerrar sesión» (barra superior y cajón móvil). */
function UserMenu({ dark = false }: { dark?: boolean }) {
  const { user, logout } = useAuth();
  const [busy, setBusy] = useState(false);
  if (user === null) return null;
  const onLogout = async () => {
    setBusy(true);
    try {
      await logout();
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex min-w-0 items-center gap-3">
      <div className="min-w-0 text-right">
        <p className={`truncate text-sm font-medium ${dark ? 'text-white' : 'text-slate-900'}`}>{user.nombre}</p>
        <div className="flex items-center justify-end gap-2">
          <span className={`hidden truncate text-xs sm:inline ${dark ? 'text-slate-400' : 'text-slate-500'}`}>{user.email}</span>
          <RoleBadge rol={user.rol} dark={dark} />
        </div>
      </div>
      <button
        type="button"
        onClick={() => void onLogout()}
        disabled={busy}
        className={[
          'inline-flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors disabled:opacity-60',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500',
          dark ? 'border border-slate-700 text-slate-200 hover:bg-slate-800' : 'border border-slate-300 text-slate-700 hover:bg-slate-50',
        ].join(' ')}
      >
        {busy ? <Spinner /> : <Icon path="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" />}
        Cerrar sesión
      </button>
    </div>
  );
}

function NotificationBell({ dark = false }: { dark?: boolean }) {
  const { user, hasPermission } = useAuth();
  const [badgeCount, setBadgeCount] = useState(0);
  const canRead = hasPermission('notifications.read');

  const refresh = useCallback(async () => {
    if (!user || !canRead) return;
    try {
      const summary = await getNotificationsSummary();
      setBadgeCount(summary.totalPendientesBadge);
    } catch {
      // Silencioso en cabecera para no interferir con la navegación.
    }
  }, [canRead, user]);

  useEffect(() => {
    void refresh();
    const onChanged = () => void refresh();
    window.addEventListener('invoiceh:notifications-changed', onChanged);
    return () => window.removeEventListener('invoiceh:notifications-changed', onChanged);
  }, [refresh]);

  if (!user || !canRead) return null;

  return (
    <Link
      to="/trabajo-diario?tab=notificaciones"
      aria-label={`Notificaciones internas (${badgeCount} pendientes)`}
      title="Notificaciones internas"
      className={[
        'relative inline-flex h-9 w-9 items-center justify-center rounded-lg transition-colors',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500',
        dark ? 'text-slate-300 hover:bg-slate-800 hover:text-white' : 'border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900',
      ].join(' ')}
    >
      <Icon path="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0" />
      {badgeCount > 0 && (
        <span className="absolute -right-1 -top-1 flex min-w-[18px] items-center justify-center rounded-full bg-red-600 px-1 py-0.5 text-[10px] font-bold leading-none text-white">
          {badgeCount > 99 ? '99+' : badgeCount}
        </span>
      )}
    </Link>
  );
}

function EnvironmentBadge() {
  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-medium text-amber-800">
      <span aria-hidden="true" className="h-2 w-2 rounded-full bg-amber-500" />
      Entorno local · Datos sintéticos
    </span>
  );
}

/** Indicador compacto en la cabecera móvil: inicial del usuario (el detalle y el cierre están en el cajón). */
function MobileUserChip() {
  const { user } = useAuth();
  if (user === null) return <span className="w-9" aria-hidden="true" />;
  return (
    <span
      title={`${user.nombre} · ${user.email}`}
      className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-800 text-sm font-semibold text-white ring-1 ring-slate-700"
    >
      <span aria-hidden="true">{user.nombre.charAt(0).toUpperCase()}</span>
      <span className="sr-only">Sesión iniciada como {user.nombre}</span>
    </span>
  );
}

/**
 * Shell responsive: barra lateral fija en escritorio (`lg:`) y cajón superpuesto en móvil/tablet
 * (se cierra con clic fuera, tecla Escape o al navegar).
 */
export default function Layout() {
  const { hasPermission } = useAuth();
  const canGlobalSearch = hasPermission('search.global');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const openButtonRef = useRef<HTMLButtonElement>(null);
  const location = useLocation();

  const closeDrawer = useCallback(() => setDrawerOpen(false), []);
  const closeSearch = useCallback(() => setSearchOpen(false), []);

  // Atajo global Ctrl+K / Cmd+K para abrir el buscador rápido (FR-41, FR-69).
  useEffect(() => {
    if (!canGlobalSearch) return undefined;
    const onGlobalKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
  }, [canGlobalSearch]);

  // Cierra el cajón al cambiar de ruta.
  useEffect(() => {
    setDrawerOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!drawerOpen) return undefined;
    closeButtonRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setDrawerOpen(false);
        openButtonRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = '';
    };
  }, [drawerOpen]);

  return (
    <div className="min-h-screen">
      {/* Barra lateral de escritorio */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col bg-slate-900 lg:flex">
        <div className="flex h-16 items-center border-b border-slate-800 px-5">
          <Brand />
        </div>
        <Navigation />
        <p className="border-t border-slate-800 px-5 py-4 text-xs text-slate-500">
          Proyecto universitario · v0.1.0
        </p>
      </aside>

      {/* Cabecera móvil / tablet */}
      <header className="fixed inset-x-0 top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-slate-800 bg-slate-900 px-4 lg:hidden">
        <button
          ref={openButtonRef}
          type="button"
          aria-label="Abrir menú de navegación"
          aria-expanded={drawerOpen}
          aria-controls="mobile-navigation"
          onClick={() => setDrawerOpen(true)}
          className="rounded-lg p-2 text-slate-300 hover:bg-slate-800 hover:text-white focus-visible:outline-2 focus-visible:outline-brand-500"
        >
          <Icon path="M3 6h18M3 12h18M3 18h18" />
        </button>
        <Brand />
        <div className="flex items-center gap-2">
          {canGlobalSearch && (
            <button
              type="button"
              aria-label="Abrir búsqueda global"
              onClick={() => setSearchOpen(true)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-300 hover:bg-slate-800 hover:text-white focus-visible:outline-2 focus-visible:outline-brand-500"
            >
              <Icon path="M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.35-4.35" />
            </button>
          )}
          <NotificationBell dark />
          <MobileUserChip />
        </div>
      </header>

      {/* Cajón móvil */}
      {drawerOpen && (
        <div className="fixed inset-0 z-40 lg:hidden" id="mobile-navigation">
          <div className="absolute inset-0 bg-slate-950/60" aria-hidden="true" onClick={closeDrawer} />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Menú de navegación"
            className="relative flex h-full w-72 max-w-[85vw] flex-col bg-slate-900 shadow-xl"
          >
            <div className="flex h-16 items-center justify-between border-b border-slate-800 px-4">
              <Brand />
              <button
                ref={closeButtonRef}
                type="button"
                aria-label="Cerrar menú de navegación"
                onClick={closeDrawer}
                className="rounded-lg p-2 text-slate-300 hover:bg-slate-800 hover:text-white focus-visible:outline-2 focus-visible:outline-brand-500"
              >
                <Icon path="M18 6L6 18M6 6l12 12" />
              </button>
            </div>
            <Navigation onNavigate={closeDrawer} />
            <div className="border-t border-slate-800 px-4 py-4">
              <UserMenu dark />
            </div>
          </div>
        </div>
      )}

      {/* Contenido */}
      <div className="pt-16 lg:pl-64 lg:pt-0">
        <div className="hidden h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white px-8 lg:flex">
          <div className="flex items-center gap-3">
            <EnvironmentBadge />
            {canGlobalSearch && (
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                className="inline-flex w-72 items-center justify-between gap-2 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs text-slate-500 transition-colors hover:border-slate-400 hover:bg-white hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-brand-500"
              >
                <span className="inline-flex items-center gap-2 truncate">
                  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="h-4 w-4 shrink-0">
                    <circle cx="11" cy="11" r="7" />
                    <path d="M21 21l-4.35-4.35" />
                  </svg>
                  <span className="truncate">Buscar clientes, facturas...</span>
                </span>
                <kbd className="rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-500">
                  Ctrl+K
                </kbd>
              </button>
            )}
          </div>
          <div className="flex items-center gap-3">
            <NotificationBell />
            <UserMenu />
          </div>
        </div>
        <div className="flex justify-center border-b border-slate-200 bg-white px-4 py-2 lg:hidden">
          <EnvironmentBadge />
        </div>
        <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <Outlet />
        </main>
      </div>

      {canGlobalSearch && <GlobalSearchModal open={searchOpen} onClose={closeSearch} />}
    </div>
  );
}
