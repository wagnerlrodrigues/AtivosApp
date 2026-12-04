import React, { useEffect, useMemo, useState } from 'react';
import { User } from '@supabase/supabase-js';
import {
  Bell,
  Briefcase,
  CalendarRange,
  Cloud,
  History,
  Newspaper,
  RefreshCw,
  Sliders,
  Smartphone,
  TrendingUp,
} from 'lucide-react';
import {
  CalibrationSettings,
  MarketAsset,
  NewsAnalysis,
  PulseQuantPayload,
  SupabaseConfig,
  TradeFeedback,
  UserTrade,
} from './types/pulsequant';
import { createInitialPayload, getMacroEvents, getTodayISO } from './data/initialPayload';
import {
  classifyCalendarDay,
  diffDaysISO,
  recalculateAnalyses,
} from './engine/quantEngine';
import {
  getSupabaseClient,
  loadSupabaseConfig,
  parseMagicHashLink,
  pullWorkspaceFromSupabase,
  pushWorkspaceToSupabase,
  saveSupabaseConfig,
} from './services/supabaseSync';
import {
  fetchLiveMacroIndicators,
  listenAndroidDeepLinks,
} from './services/androidBridge';
import { DashboardCalendarTab } from './components/DashboardCalendarTab';
import { PortfolioRiskTab } from './components/PortfolioRiskTab';
import { MarketTab } from './components/MarketTab';
import { NewsCollectTab } from './components/NewsCollectTab';
import {
  CalibrationTab,
  HistoryFeedbackTab,
} from './components/CalibrationAndHistoryTabs';
import {
  AndroidBuildModal,
  SmartAlertsModal,
  SupabaseSyncModal,
} from './components/SupabaseAndAndroidModals';

type TabId = 'dashboard' | 'portfolio' | 'market' | 'news' | 'calibration' | 'history';

const WORKSPACE_STORAGE_KEY = 'pulsequant_workspace_payload_v2';

function loadLocalPayload(): PulseQuantPayload {
  const fallback = createInitialPayload();
  try {
    const raw = localStorage.getItem(WORKSPACE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PulseQuantPayload>;
      if (parsed?.version === 2 && Array.isArray(parsed.analyses)) {
        return {
          ...fallback,
          ...parsed,
          calibration: {
            ...fallback.calibration,
            ...(parsed.calibration ?? {}),
          },
          autoCollect: {
            ...fallback.autoCollect,
            ...(parsed.autoCollect ?? {}),
          },
          macroIndicators:
            Array.isArray(parsed.macroIndicators) && parsed.macroIndicators.length > 0
              ? parsed.macroIndicators
              : fallback.macroIndicators,
          marketAssets:
            Array.isArray(parsed.marketAssets) && parsed.marketAssets.length > 0
              ? parsed.marketAssets
              : fallback.marketAssets,
          analyses: parsed.analyses,
          feedItems: Array.isArray(parsed.feedItems) ? parsed.feedItems : [],
        };
      }
    }
  } catch {
    // ignore corrupted local storage
  }
  return fallback;
}

export default function App() {
  const [payload, setPayload] = useState<PulseQuantPayload>(loadLocalPayload);
  const [activeTab, setActiveTab] = useState<TabId>('dashboard');

  // Supabase & Android sync state
  const [sbConfig, setSbConfig] = useState<SupabaseConfig>(loadSupabaseConfig);
  const [sbUser, setSbUser] = useState<User | null>(null);
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [macroRefreshing, setMacroRefreshing] = useState(false);

  // Modals
  const [sbModalOpen, setSbModalOpen] = useState(false);
  const [alertsModalOpen, setAlertsModalOpen] = useState(false);
  const [androidModalOpen, setAndroidModalOpen] = useState(false);

  // Persist workspace payload in localStorage
  useEffect(() => {
    try {
      localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore quota error
    }
  }, [payload]);

  // Restore persisted Supabase Auth session when config is present
  useEffect(() => {
    const client = getSupabaseClient(sbConfig);
    if (!client) {
      setSbUser(null);
      return;
    }
    let active = true;
    client.auth
      .getUser()
      .then(({ data }) => {
        if (active) setSbUser(data.user ?? null);
      })
      .catch(() => {
        if (active) setSbUser(null);
      });
    return () => {
      active = false;
    };
  }, [sbConfig.url, sbConfig.anonKey]);

  // Magic Hash Link (#sb_url=...&sb_key=...&ws=...) & Android Deep Link listener
  useEffect(() => {
    const applyDeepConfig = (rawUrl: string) => {
      const parsed = parseMagicHashLink(rawUrl);
      if (!parsed) return;
      setSbConfig((prev) => {
        const next: SupabaseConfig = {
          url: parsed.url || prev.url,
          anonKey: parsed.anonKey || prev.anonKey,
          workspaceId: parsed.workspaceId || prev.workspaceId,
        };
        saveSupabaseConfig(next);
        return next;
      });
      setSyncMessage('Configuração Supabase aplicada automaticamente via Magic Link.');
      // Limpa credenciais sensíveis da barra de endereço após aplicar
      if (window.location.hash && window.history?.replaceState) {
        window.history.replaceState(
          null,
          '',
          `${window.location.pathname}${window.location.search}`
        );
      }
    };

    if (window.location.hash) {
      applyDeepConfig(window.location.hash);
    }
    return listenAndroidDeepLinks(applyDeepConfig);
  }, []);

  // Fetch live macro indicators on first load
  const handleRefreshMacro = async () => {
    setMacroRefreshing(true);
    try {
      const live = await fetchLiveMacroIndicators();
      if (live.length > 0) {
        setPayload((prev) => ({
          ...prev,
          macroIndicators: prev.macroIndicators.map((existing) => {
            const updated = live.find((l) => l.symbol === existing.symbol);
            return updated ?? existing;
          }),
          savedAt: new Date().toISOString(),
        }));
      }
    } catch {
      // Keep cached indicators if offline
    } finally {
      setMacroRefreshing(false);
    }
  };

  useEffect(() => {
    handleRefreshMacro();
  }, []);

  // Compute smart alerts (Zona Verde aberta, Alvo de Venda, Eventos Macro <= 3 dias)
  const todayISO = getTodayISO();
  const smartAlerts = useMemo(() => {
    const list: Array<{
      id: string;
      level: 'green' | 'sell' | 'macro';
      title: string;
      detail: string;
    }> = [];

    for (const anl of payload.analyses) {
      for (const rec of anl.recommendations) {
        const zone = classifyCalendarDay(todayISO, rec.schedule);
        if (zone.zone === 'green' && !rec.userTrade.sellDate) {
          list.push({
            id: `al-g-${rec.id}`,
            level: 'green',
            title: `Zona Verde Aberta — ${rec.asset} (${rec.horizon})`,
            detail: `Entrada ideal até ${rec.schedule.buyEndDate} · Prob. Ganho ${rec.gainProbability}% (IIN ${anl.influenceScore}).`,
          });
        } else if (zone.zone === 'sell' && !rec.userTrade.sellDate) {
          list.push({
            id: `al-s-${rec.id}`,
            level: 'sell',
            title: `Alvo de Venda Ativo — ${rec.asset}`,
            detail: `Janela de saque/realização até ${rec.schedule.sellLimitDate}.`,
          });
        }
      }
    }

    for (const ev of getMacroEvents(todayISO)) {
      const days = diffDaysISO(todayISO, ev.date);
      if (days >= 0 && days <= 3) {
        list.push({
          id: `al-m-${ev.id}`,
          level: 'macro',
          title: `Evento Macro em ${days === 0 ? 'Hoje' : `${days} dias`} — ${ev.title}`,
          detail: ev.note,
        });
      }
    }
    return list;
  }, [payload.analyses, todayISO]);

  // Mutation handlers
  const handleUpdateTrade = (analysisId: string, recId: string, trade: UserTrade) => {
    setPayload((prev) => ({
      ...prev,
      analyses: prev.analyses.map((anl) =>
        anl.id !== analysisId
          ? anl
          : {
              ...anl,
              recommendations: anl.recommendations.map((rec) =>
                rec.id !== recId ? rec : { ...rec, userTrade: trade }
              ),
            }
      ),
      savedAt: new Date().toISOString(),
    }));
  };

  const handleUpdateFeedback = (
    analysisId: string,
    recId: string,
    feedback: TradeFeedback
  ) => {
    setPayload((prev) => ({
      ...prev,
      analyses: prev.analyses.map((anl) =>
        anl.id !== analysisId
          ? anl
          : {
              ...anl,
              recommendations: anl.recommendations.map((rec) =>
                rec.id !== recId ? rec : { ...rec, feedback }
              ),
            }
      ),
      savedAt: new Date().toISOString(),
    }));
  };

  const handleUpsertAsset = (asset: MarketAsset) => {
    setPayload((prev) => {
      const exists = prev.marketAssets.some((a) => a.ticker === asset.ticker);
      return {
        ...prev,
        marketAssets: exists
          ? prev.marketAssets.map((a) => (a.ticker === asset.ticker ? asset : a))
          : [asset, ...prev.marketAssets],
        savedAt: new Date().toISOString(),
      };
    });
  };

  const handleAddAnalysis = (analysis: NewsAnalysis) => {
    setPayload((prev) => ({
      ...prev,
      analyses: [analysis, ...prev.analyses],
      savedAt: new Date().toISOString(),
    }));
  };

  const handleChangeCalibration = (nextCal: CalibrationSettings) => {
    setPayload((prev) => ({
      ...prev,
      calibration: nextCal,
      analyses: recalculateAnalyses(prev.analyses, nextCal),
      savedAt: new Date().toISOString(),
    }));
  };

  const handleSaveSupabaseConfig = (next: SupabaseConfig) => {
    setSbConfig(next);
    saveSupabaseConfig(next);
  };

  const handlePullSupabase = async (overrideCfg?: SupabaseConfig) => {
    const activeCfg = overrideCfg ?? sbConfig;
    if (overrideCfg) {
      handleSaveSupabaseConfig(overrideCfg);
    }
    setSyncBusy(true);
    setSyncMessage(null);
    const res = await pullWorkspaceFromSupabase(activeCfg, sbUser);
    if (res.error) {
      setSyncMessage(`Erro ao puxar: ${res.error}`);
    } else if (res.payload) {
      setPayload(res.payload);
      setSyncMessage('Workspace sincronizado da nuvem com sucesso.');
    } else {
      setSyncMessage('Nenhum registro encontrado ainda para este workspace_id.');
    }
    setSyncBusy(false);
  };

  const handlePushSupabase = async (overrideCfg?: SupabaseConfig) => {
    const activeCfg = overrideCfg ?? sbConfig;
    if (overrideCfg) {
      handleSaveSupabaseConfig(overrideCfg);
    }
    setSyncBusy(true);
    setSyncMessage(null);
    const res = await pushWorkspaceToSupabase(activeCfg, sbUser, payload);
    setSyncMessage(
      res.ok
        ? 'Dados enviados para public.pulsequant_workspaces com sucesso.'
        : `Erro ao enviar: ${res.error}`
    );
    setSyncBusy(false);
  };

  const tabs: Array<{
    id: TabId;
    label: string;
    shortLabel: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'dashboard', label: 'Dashboard & Calendário', shortLabel: 'Calendário', icon: CalendarRange },
    { id: 'portfolio', label: 'Carteira & Risco', shortLabel: 'Carteira', icon: Briefcase },
    { id: 'market', label: 'Mercado & B3', shortLabel: 'Mercado', icon: TrendingUp },
    { id: 'news', label: 'Notícias & Coleta', shortLabel: 'Notícias', icon: Newspaper },
    { id: 'calibration', label: 'Calibração', shortLabel: 'Calibrar', icon: Sliders },
    { id: 'history', label: 'Histórico & Auditoria', shortLabel: 'Histórico', icon: History },
  ];

  const isSupabaseConfigured = Boolean(sbConfig.url && sbConfig.anonKey);

  return (
    <div className="min-h-screen bg-[#090d16] text-slate-100 flex flex-col">
      {/* Top Bar Compacta */}
      <header className="sticky top-0 z-30 bg-[#090d16]/95 backdrop-blur-md border-b border-slate-800/90">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <span className="text-lg font-extrabold tracking-tight text-slate-100 whitespace-nowrap shrink-0">
            Pulse<span className="text-emerald-400">Quant</span>
          </span>

          {/* Navegação Desktop */}
          <nav className="hidden lg:flex items-center gap-1">
            {tabs.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[#0f1623] text-emerald-400 border border-slate-700'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {tab.shortLabel}
                </button>
              );
            })}
          </nav>

          {/* Ações Rápidas (Alertas, Supabase, Android Build) */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setAlertsModalOpen(true)}
              aria-label="Alertas Inteligentes"
              className="relative min-h-[40px] min-w-[40px] px-2.5 flex items-center justify-center gap-1.5 rounded-lg bg-[#0f1623] border border-slate-800 text-slate-300 hover:text-white cursor-pointer"
            >
              <Bell className="w-4 h-4 text-cyan-400" />
              <span className="text-xs font-mono tabular-nums text-cyan-300">
                {smartAlerts.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setSbModalOpen(true)}
              className="min-h-[40px] px-3 rounded-lg bg-[#0f1623] border border-slate-800 text-xs font-medium text-slate-300 hover:text-white inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Cloud
                className={`w-4 h-4 ${
                  isSupabaseConfigured ? 'text-emerald-400' : 'text-slate-500'
                }`}
              />
              <span className="hidden sm:inline">
                {isSupabaseConfigured ? 'Supabase' : 'Local'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setAndroidModalOpen(true)}
              className="min-h-[40px] px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-xs font-semibold text-slate-950 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Smartphone className="w-4 h-4" />
              <span>Android APK</span>
            </button>
          </div>
        </div>

        {/* Ticker Macro Horizontal (Compacto) */}
        <div className="border-t border-slate-800/70 bg-[#0b101b]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2 flex items-center justify-between gap-4 overflow-x-auto">
            <div className="flex items-center gap-5 shrink-0">
              {payload.macroIndicators.map((ind) => (
                <div
                  key={ind.symbol}
                  className="flex items-center gap-2 text-xs font-mono tabular-nums whitespace-nowrap"
                >
                  <span className="text-slate-500 font-sans text-[11px] font-medium">
                    {ind.label}
                  </span>
                  <span className="text-slate-100 font-semibold">{ind.value}</span>
                  {ind.changePct !== 0 && (
                    <span
                      className={
                        ind.changePct > 0 ? 'text-emerald-400' : 'text-rose-400'
                      }
                    >
                      {ind.changePct > 0 ? '+' : ''}
                      {ind.changePct.toFixed(2)}%
                    </span>
                  )}
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={handleRefreshMacro}
              disabled={macroRefreshing}
              aria-label="Atualizar cotações macro"
              className="text-[11px] text-slate-400 hover:text-cyan-300 inline-flex items-center gap-1 shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${macroRefreshing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Atualizar</span>
            </button>
          </div>
        </div>
      </header>

      {/* Conteúdo Principal */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-5 pb-24 lg:pb-10">
        {activeTab === 'dashboard' && (
          <DashboardCalendarTab
            analyses={payload.analyses}
            marketAssets={payload.marketAssets}
            onUpdateTrade={handleUpdateTrade}
          />
        )}

        {activeTab === 'portfolio' && (
          <PortfolioRiskTab
            analyses={payload.analyses}
            marketAssets={payload.marketAssets}
          />
        )}

        {activeTab === 'market' && (
          <MarketTab
            assets={payload.marketAssets}
            onUpsertAsset={handleUpsertAsset}
          />
        )}

        {activeTab === 'news' && (
          <NewsCollectTab
            autoCollect={payload.autoCollect}
            calibration={payload.calibration}
            feedItems={payload.feedItems}
            onUpdateAutoCollect={(next) =>
              setPayload((p) => ({ ...p, autoCollect: next }))
            }
            onUpdateFeedItems={(items) =>
              setPayload((p) => ({ ...p, feedItems: items }))
            }
            onAddAnalysis={handleAddAnalysis}
          />
        )}

        {activeTab === 'calibration' && (
          <CalibrationTab
            calibration={payload.calibration}
            onChangeCalibration={handleChangeCalibration}
          />
        )}

        {activeTab === 'history' && (
          <HistoryFeedbackTab
            payload={payload}
            onUpdateFeedback={handleUpdateFeedback}
          />
        )}
      </main>

      {/* Barra de Navegação Inferior Mobile (Touch targets >= 44dp) */}
      <nav
        aria-label="Navegação Mobile"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#090d16]/95 backdrop-blur-md border-t border-slate-800 pb-safe"
      >
        <div className="grid grid-cols-6 h-16">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-[44px] flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
                  active ? 'text-emerald-400' : 'text-slate-500 hover:text-slate-300'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[10px] font-medium truncate max-w-full px-0.5">
                  {tab.shortLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Modais */}
      <SupabaseSyncModal
        isOpen={sbModalOpen}
        onClose={() => setSbModalOpen(false)}
        config={sbConfig}
        sbUser={sbUser}
        onSaveConfig={handleSaveSupabaseConfig}
        onSetUser={setSbUser}
        onPull={handlePullSupabase}
        onPush={handlePushSupabase}
        syncBusy={syncBusy}
        syncMessage={syncMessage}
      />

      <SmartAlertsModal
        isOpen={alertsModalOpen}
        onClose={() => setAlertsModalOpen(false)}
        alerts={smartAlerts}
      />

      <AndroidBuildModal
        isOpen={androidModalOpen}
        onClose={() => setAndroidModalOpen(false)}
      />
    </div>
  );
}
