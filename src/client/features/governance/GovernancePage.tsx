import { useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { useAuth } from '../../auth/AuthContext';
import ApiClientsTab from './ApiClientsTab';
import BackupsTab from './BackupsTab';
import EmitterConfigTab from './EmitterConfigTab';
import GdprTab from './GdprTab';
import ImportsTab from './ImportsTab';
import PeriodsGestoriaTab from './PeriodsGestoriaTab';

type GovernanceTabId = 'emisor' | 'periodos' | 'importaciones' | 'rgpd' | 'backups' | 'api-externa';

interface TabSpec {
  id: GovernanceTabId;
  label: string;
  permission?: string;
}

const ALL_TABS: readonly TabSpec[] = [
  { id: 'emisor', label: 'Emisor y Parámetros', permission: 'governance.config.read' },
  { id: 'periodos', label: 'Periodos y Gestoría', permission: 'periods.read' },
  { id: 'importaciones', label: 'Importación CSV y Migración', permission: 'imports.clients' },
  { id: 'rgpd', label: 'RGPD / Anonimización', permission: 'gdpr.manage' },
  { id: 'backups', label: 'Copias de Seguridad', permission: 'backups.manage' },
  { id: 'api-externa', label: 'API Externa', permission: 'api_clients.manage' },
];

export default function GovernancePage() {
  const { hasPermission } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const visibleTabs = useMemo(
    () => ALL_TABS.filter((tab) => tab.permission === undefined || hasPermission(tab.permission)),
    [hasPermission],
  );

  const requestedTab = searchParams.get('tab') as GovernanceTabId | null;
  const activeTab: GovernanceTabId =
    requestedTab && visibleTabs.some((t) => t.id === requestedTab)
      ? requestedTab
      : (visibleTabs[0]?.id ?? 'emisor');

  const setActiveTab = (tabId: GovernanceTabId) => {
    setSearchParams({ tab: tabId }, { replace: true });
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Configuración y Gobierno</h1>
        <p className="mt-1 text-sm text-slate-600">
          Parámetros globales del emisor, cierre de periodos contables, paquetes para gestoría, importación CSV/migración, RGPD, copias de seguridad y API externa.
        </p>
      </div>

      {/* Pestañas responsive */}
      <div className="border-b border-slate-200">
        <nav aria-label="Secciones de configuración" className="-mb-px flex gap-1 overflow-x-auto">
          {visibleTabs.map((tab) => {
            const selected = tab.id === activeTab;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={[
                  'whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-medium transition-colors',
                  selected
                    ? 'border-brand-700 text-brand-700'
                    : 'border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900',
                ].join(' ')}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>
      </div>

      <div>
        {activeTab === 'emisor' && <EmitterConfigTab />}
        {activeTab === 'periodos' && <PeriodsGestoriaTab />}
        {activeTab === 'importaciones' && <ImportsTab />}
        {activeTab === 'rgpd' && <GdprTab />}
        {activeTab === 'backups' && <BackupsTab />}
        {activeTab === 'api-externa' && <ApiClientsTab />}
      </div>
    </div>
  );
}
