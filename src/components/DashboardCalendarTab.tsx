import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ChevronLeft,
  ChevronRight,
  Edit3,
  X,
} from 'lucide-react';
import {
  Horizon,
  MarketAsset,
  NewsAnalysis,
  Recommendation,
  UserTrade,
} from '../types/pulsequant';
import {
  classifyCalendarDay,
  CREDIBILITY_MAP,
  formatISODate,
} from '../engine/quantEngine';
import { getTodayISO } from '../data/initialPayload';

interface DashboardCalendarTabProps {
  analyses: NewsAnalysis[];
  marketAssets: MarketAsset[];
  onUpdateTrade: (analysisId: string, recId: string, trade: UserTrade) => void;
}

interface FlatRec {
  analysis: NewsAnalysis;
  rec: Recommendation;
}

const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

export const DashboardCalendarTab: React.FC<DashboardCalendarTabProps> = ({
  analyses,
  marketAssets,
  onUpdateTrade,
}) => {
  const todayISO = getTodayISO();
  const [horizonFilter, setHorizonFilter] = useState<'Todos' | Horizon>('Todos');
  const [selectedRecId, setSelectedRecId] = useState<string>('');
  const [calendarMonth, setCalendarMonth] = useState<Date>(() => {
    const [y, m] = todayISO.split('-').map(Number);
    return new Date(y, (m || 1) - 1, 1);
  });

  // Trade registration modal state
  const [tradeModalRec, setTradeModalRec] = useState<FlatRec | null>(null);
  const [tradeError, setTradeError] = useState<string | null>(null);
  const [tradeDraft, setTradeDraft] = useState<UserTrade>({
    buyDate: '',
    buyPrice: null,
    investedAmount: null,
    sellDate: '',
    sellPrice: null,
    notes: '',
  });

  const allRecs = useMemo<FlatRec[]>(() => {
    const list: FlatRec[] = [];
    for (const analysis of analyses) {
      for (const rec of analysis.recommendations) {
        list.push({ analysis, rec });
      }
    }
    return list;
  }, [analyses]);

  const filteredRecs = useMemo(
    () =>
      horizonFilter === 'Todos'
        ? allRecs
        : allRecs.filter((item) => item.rec.horizon === horizonFilter),
    [allRecs, horizonFilter]
  );

  const activeItem = useMemo<FlatRec | undefined>(() => {
    if (selectedRecId) {
      const found = filteredRecs.find((f) => f.rec.id === selectedRecId);
      if (found) return found;
    }
    return filteredRecs[0] ?? allRecs[0];
  }, [filteredRecs, allRecs, selectedRecId]);

  // KPI metrics
  const kpis = useMemo(() => {
    const greenNow = allRecs.filter(
      ({ rec }) => classifyCalendarDay(todayISO, rec.schedule).zone === 'green'
    ).length;
    const sellNow = allRecs.filter(
      ({ rec }) => classifyCalendarDay(todayISO, rec.schedule).zone === 'sell'
    ).length;
    const avgGain =
      allRecs.length > 0
        ? Math.round(
            allRecs.reduce((acc, item) => acc + item.rec.gainProbability, 0) / allRecs.length
          )
        : 0;
    const avgIin =
      analyses.length > 0
        ? Math.round(
            analyses.reduce((acc, a) => acc + a.influenceScore, 0) / analyses.length
          )
        : 0;
    return { greenNow, sellNow, avgGain, avgIin };
  }, [allRecs, analyses, todayISO]);

  // Build month calendar grid
  const monthDays = useMemo(() => {
    const year = calendarMonth.getFullYear();
    const month = calendarMonth.getMonth();
    const firstWeekday = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    const cells: Array<{ iso: string | null; dayNum: number | null }> = [];
    for (let i = 0; i < firstWeekday; i++) {
      cells.push({ iso: null, dayNum: null });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({ iso: formatISODate(new Date(year, month, d)), dayNum: d });
    }
    return cells;
  }, [calendarMonth]);

  const monthLabel = calendarMonth.toLocaleDateString('pt-BR', {
    month: 'long',
    year: 'numeric',
  });

  const openTradeModal = (item: FlatRec, prefillDate?: string) => {
    const assetPrice =
      marketAssets.find((a) => a.ticker === item.rec.asset)?.price ?? null;
    const existing = item.rec.userTrade;
    const shouldPrefillSell =
      Boolean(existing.buyDate) &&
      !existing.sellDate &&
      Boolean(prefillDate) &&
      (prefillDate as string) >= existing.buyDate;

    setTradeError(null);
    setTradeModalRec(item);
    setTradeDraft({
      buyDate: existing.buyDate || prefillDate || todayISO,
      buyPrice: existing.buyPrice ?? assetPrice,
      investedAmount: existing.investedAmount ?? 2000,
      sellDate: existing.sellDate || (shouldPrefillSell ? (prefillDate as string) : ''),
      sellPrice: existing.sellPrice ?? (shouldPrefillSell ? assetPrice : null),
      notes: existing.notes || '',
    });
  };

  const handleSaveTrade = () => {
    if (!tradeModalRec) return;
    if (tradeDraft.buyDate && tradeDraft.sellDate && tradeDraft.sellDate < tradeDraft.buyDate) {
      setTradeError('A data de venda não pode ser anterior à data de compra.');
      return;
    }
    if (
      (tradeDraft.buyPrice !== null && tradeDraft.buyPrice < 0) ||
      (tradeDraft.sellPrice !== null && tradeDraft.sellPrice < 0) ||
      (tradeDraft.investedAmount !== null && tradeDraft.investedAmount < 0)
    ) {
      setTradeError('Preços e valor investido não podem ser negativos.');
      return;
    }
    onUpdateTrade(tradeModalRec.analysis.id, tradeModalRec.rec.id, tradeDraft);
    setTradeModalRec(null);
    setTradeError(null);
  };

  const decayChartData = useMemo(() => {
    if (!activeItem) return [];
    return activeItem.analysis.impactDecayCurve.map((val, idx) => ({
      day: `D+${idx}`,
      forca: val,
    }));
  }, [activeItem]);

  const scenarioChartData = useMemo(() => {
    if (!activeItem) return [];
    return [
      {
        name: 'Otimista',
        prob: activeItem.rec.scenarios.optimistic,
        color: '#10b981',
      },
      {
        name: 'Base',
        prob: activeItem.rec.scenarios.base,
        color: '#22d3ee',
      },
      {
        name: 'Pessimista',
        prob: activeItem.rec.scenarios.pessimistic,
        color: '#f43f5e',
      },
    ];
  }, [activeItem]);

  return (
    <div className="space-y-6">
      {/* 4 KPIs Principais */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[#0f1623] border border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-400">Zona Verde Aberta</div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-emerald-400">
            {kpis.greenNow}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Entradas ideais hoje ({todayISO})
          </div>
        </div>

        <div className="bg-[#0f1623] border border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-400">Janela de Venda</div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-rose-400">
            {kpis.sellNow}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Sinais no alvo de realização
          </div>
        </div>

        <div className="bg-[#0f1623] border border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-400">Prob. Média de Ganho</div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-cyan-300">
            {kpis.avgGain}%
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Complemento da PAP calibrada
          </div>
        </div>

        <div className="bg-[#0f1623] border border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-400">IIN Médio Ativo</div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-100">
            {kpis.avgIin}
            <span className="text-sm font-normal text-slate-500">/100</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Índice de Influência das Notícias
          </div>
        </div>
      </section>

      {/* Filtro por Horizonte */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-[#0f1623] border border-slate-800 rounded-xl">
          {(['Todos', 'Diário', 'Semanal', 'Mensal'] as const).map((h) => (
            <button
              key={h}
              type="button"
              onClick={() => setHorizonFilter(h)}
              className={`min-h-[40px] px-3.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                horizonFilter === h
                  ? 'bg-emerald-500 text-slate-950 font-semibold'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              {h}
            </button>
          ))}
        </div>

        {activeItem && (
          <button
            type="button"
            onClick={() => openTradeModal(activeItem)}
            className="min-h-[44px] inline-flex items-center gap-2 px-4 text-xs font-semibold text-white bg-violet-600 hover:bg-violet-500 rounded-xl transition-colors whitespace-nowrap cursor-pointer"
          >
            <Edit3 className="w-4 h-4" />
            Registrar Compra / Venda ({activeItem.rec.asset})
          </button>
        )}
      </div>

      {/* Calendário Dinâmico de Risco + Cards de Sinais */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Lista de Recomendações */}
        <div className="xl:col-span-5 space-y-3">
          <h2 className="text-sm font-semibold text-slate-200">
            Sinais Ativos ({filteredRecs.length})
          </h2>

          {filteredRecs.length === 0 ? (
            <div className="bg-[#0f1623] border border-slate-800 rounded-xl p-6 text-center text-xs text-slate-400">
              Nenhuma recomendação para o horizonte selecionado.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredRecs.map((item) => {
                const { analysis, rec } = item;
                const isSelected = activeItem?.rec.id === rec.id;
                const todayZone = classifyCalendarDay(todayISO, rec.schedule);
                const cred = CREDIBILITY_MAP[analysis.credibilityKey];
                const hasBuy = Boolean(rec.userTrade.buyDate);

                return (
                  <button
                    key={rec.id}
                    type="button"
                    onClick={() => setSelectedRecId(rec.id)}
                    className={`w-full text-left bg-[#0f1623] rounded-xl p-4 border transition-colors cursor-pointer ${
                      isSelected
                        ? 'border-cyan-400/70 bg-[#131c2e]'
                        : 'border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs text-slate-400">
                          <span className="font-mono font-bold text-base text-slate-100">
                            {rec.asset}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{rec.horizon}</span>
                          <span aria-hidden="true">·</span>
                          <span>{rec.sector}</span>
                        </div>
                        <div className="mt-1 text-xs font-medium text-slate-300 line-clamp-2">
                          {analysis.title}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-sm font-mono font-bold tabular-nums text-emerald-400">
                          {rec.gainProbability}% ganho
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-rose-400">
                          PAP {rec.lossProbability}%
                        </div>
                      </div>
                    </div>

                    <div className="mt-3 pt-2.5 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span
                        className="font-semibold"
                        style={{
                          color:
                            todayZone.zone === 'green'
                              ? '#34d399'
                              : todayZone.zone === 'sell'
                                ? '#fb7185'
                                : todayZone.zone === 'rising' || todayZone.zone === 'high'
                                  ? '#fbbf24'
                                  : '#94a3b8',
                        }}
                      >
                        Hoje: {todayZone.label}
                      </span>
                      <span className="text-slate-400 font-mono tabular-nums">
                        IIN {analysis.influenceScore} · {cred.label}
                        {hasBuy ? ' · COMPREI' : ''}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Grade Mensal Interativa do Calendário de Risco */}
        <div className="xl:col-span-7 bg-[#0f1623] border border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                Calendário Dinâmico de Risco — {activeItem?.rec.asset || 'Selecione'}
              </h2>
              {activeItem && (
                <p className="text-xs text-slate-400 mt-0.5 font-mono tabular-nums">
                  Compra: {activeItem.rec.schedule.buyStartDate} a{' '}
                  {activeItem.rec.schedule.buyEndDate} · Venda:{' '}
                  {activeItem.rec.schedule.sellTargetDate} a{' '}
                  {activeItem.rec.schedule.sellLimitDate}
                </p>
              )}
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  const [y, m] = todayISO.split('-').map(Number);
                  setCalendarMonth(new Date(y, (m || 1) - 1, 1));
                }}
                className="min-h-[40px] px-2.5 text-[11px] font-medium rounded-lg border border-slate-800 text-cyan-300 hover:bg-slate-800 cursor-pointer"
              >
                Hoje
              </button>
              <button
                type="button"
                onClick={() =>
                  setCalendarMonth(
                    (prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1)
                  )
                }
                aria-label="Mês anterior"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-slate-800 text-slate-300 hover:bg-slate-800 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-3 text-xs font-semibold capitalize text-slate-200 min-w-[124px] text-center">
                {monthLabel}
              </span>
              <button
                type="button"
                onClick={() =>
                  setCalendarMonth(
                    (prev) => new Date(prev.getFullYear(), prev.getMonth() + 1, 1)
                  )
                }
                aria-label="Próximo mês"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-slate-800 text-slate-300 hover:bg-slate-800 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Dias da Semana */}
          <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-medium text-slate-500">
            {WEEKDAYS.map((w) => (
              <div key={w} className="py-1">
                {w}
              </div>
            ))}
          </div>

          {/* Grade de Dias */}
          <div className="grid grid-cols-7 gap-1.5">
            {monthDays.map((cell, idx) => {
              if (!cell.iso || cell.dayNum === null || !activeItem) {
                return <div key={`empty-${idx}`} className="h-14 sm:h-16 rounded-lg bg-[#0b101b]" />;
              }

              const dayIso = cell.iso;
              const info = classifyCalendarDay(dayIso, activeItem.rec.schedule);
              const isToday = dayIso === todayISO;
              const isBought = activeItem.rec.userTrade.buyDate === dayIso;
              const isSold = activeItem.rec.userTrade.sellDate === dayIso;

              return (
                <button
                  key={dayIso}
                  type="button"
                  onClick={() => openTradeModal(activeItem, dayIso)}
                  style={{ backgroundColor: info.bgHex }}
                  className={`relative h-14 sm:h-16 rounded-lg p-1.5 flex flex-col justify-between text-left border transition-transform active:scale-[0.97] cursor-pointer ${
                    info.borderClass
                  } ${isToday ? 'ring-2 ring-cyan-400 ring-offset-1 ring-offset-[#0f1623]' : ''}`}
                >
                  <div className="flex items-center justify-between w-full">
                    <span
                      className={`text-xs font-mono font-bold tabular-nums ${info.textClass}`}
                    >
                      {cell.dayNum}
                    </span>
                    {isToday && (
                      <span className="text-[9px] font-bold px-1 rounded bg-cyan-950/90 text-cyan-300">
                        HOJE
                      </span>
                    )}
                  </div>

                  <div className="flex flex-col gap-0.5 leading-none">
                    {isBought && isSold ? (
                      <span className="text-[9px] font-bold px-1 py-0.5 rounded bg-indigo-600 text-white truncate">
                        C/V DIA
                      </span>
                    ) : isBought ? (
                      <span className="text-[9px] font-bold px-1 py-0.5 rounded bg-[#8b5cf6] text-white truncate">
                        COMPREI
                      </span>
                    ) : isSold ? (
                      <span className="text-[9px] font-bold px-1 py-0.5 rounded bg-[#38bdf8] text-slate-950 truncate">
                        VENDI
                      </span>
                    ) : (
                      <span className={`text-[10px] font-semibold truncate ${info.textClass}`}>
                        {info.shortTag}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Legenda Compacta */}
          <div className="pt-2 border-t border-slate-800 flex flex-wrap gap-x-4 gap-y-2 text-[11px] text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#10b981]" /> Zona Verde (Ideal)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#a3e635]" /> Risco Leve
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#f59e0b]" /> Crescente
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#f97316]" /> Alto Risco
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#f43f5e]" /> Janela Venda
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#8b5cf6]" /> COMPREI
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#38bdf8]" /> VENDI
            </span>
          </div>
        </div>
      </div>

      {/* Gráficos: Curva de Decaimento + Cenários Probabilísticos */}
      {activeItem && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-[#0f1623] border border-slate-800 rounded-xl p-4 sm:p-5">
            <div className="flex items-baseline justify-between mb-3">
              <h3 className="text-sm font-semibold text-slate-100">
                Curva de Decaimento de Impacto
              </h3>
              <span className="text-xs text-slate-400">
                {activeItem.analysis.impactDurationLabel}
              </span>
            </div>
            <div className="h-52">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={decayChartData}>
                  <defs>
                    <linearGradient id="pqDecayGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="day" stroke="#64748b" fontSize={11} />
                  <YAxis domain={[0, 100]} stroke="#64748b" fontSize={11} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#090d16',
                      borderColor: '#1e293b',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="forca"
                    name="Força do Impacto (%)"
                    stroke="#10b981"
                    strokeWidth={2}
                    fill="url(#pqDecayGrad)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="bg-[#0f1623] border border-slate-800 rounded-xl p-4 sm:p-5">
            <div className="flex items-baseline justify-between mb-3">
              <h3 className="text-sm font-semibold text-slate-100">
                Cenários Probabilísticos ({activeItem.rec.asset})
              </h3>
              <span className="text-xs font-mono tabular-nums text-slate-400">
                {activeItem.rec.action}
              </span>
            </div>
            <div className="h-52">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={scenarioChartData} layout="vertical" margin={{ left: 10 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" horizontal={false} />
                  <XAxis type="number" domain={[0, 100]} stroke="#64748b" fontSize={11} unit="%" />
                  <YAxis type="category" dataKey="name" stroke="#cbd5e1" fontSize={12} width={84} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#090d16',
                      borderColor: '#1e293b',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                    formatter={(val: unknown) => [`${val}%`, 'Probabilidade']}
                  />
                  <Bar dataKey="prob" radius={[0, 6, 6, 0]} barSize={24}>
                    {scenarioChartData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
            <p className="mt-2 text-xs text-slate-400 leading-relaxed">
              {activeItem.rec.rationale}
            </p>
          </div>
        </div>
      )}

      {/* Modal de Registro de Compra / Venda (adaptado ao teclado Android) */}
      {tradeModalRec && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full sm:max-w-md bg-[#0f1623] border border-slate-700 rounded-t-2xl sm:rounded-2xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">
                  Operação — {tradeModalRec.rec.asset}
                </h3>
                <p className="text-xs text-slate-400">
                  Registre data de entrada/saída para auditar seu timing
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTradeModalRec(null)}
                aria-label="Fechar"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-400 hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto">
              {tradeError && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
                  {tradeError}
                </div>
              )}
              {/* Comparativo instantâneo de timing */}
              {tradeDraft.buyDate && (
                <div className="p-3 rounded-xl bg-[#090d16] border border-slate-800 text-xs space-y-1">
                  {(() => {
                    const zoneInfo = classifyCalendarDay(
                      tradeDraft.buyDate,
                      tradeModalRec.rec.schedule
                    );
                    const adjustedPap = Math.min(
                      95,
                      tradeModalRec.rec.lossProbability + zoneInfo.timingRiskDelta
                    );
                    return (
                      <>
                        <div className="flex items-center justify-between">
                          <span className="text-slate-400">Timing da Entrada:</span>
                          <span className="font-semibold text-emerald-400">
                            {zoneInfo.label}
                          </span>
                        </div>
                        <div className="flex items-center justify-between font-mono tabular-nums">
                          <span className="text-slate-400">Risco Ajustado (PAP):</span>
                          <span className="text-slate-200">
                            {adjustedPap}% ({zoneInfo.timingRiskDelta === 0 ? 'ideal' : `+${zoneInfo.timingRiskDelta}% atraso`})
                          </span>
                        </div>
                      </>
                    );
                  })()}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Data Compra (COMPREI)</label>
                  <input
                    type="date"
                    value={tradeDraft.buyDate}
                    onChange={(e) =>
                      setTradeDraft((p) => ({ ...p, buyDate: e.target.value }))
                    }
                    className="w-full min-h-[44px] px-3 text-xs font-mono text-slate-100 bg-[#090d16] border border-slate-700 rounded-xl focus:outline-none focus:border-violet-500"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Preço Compra (R$)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={tradeDraft.buyPrice ?? ''}
                    onChange={(e) =>
                      setTradeDraft((p) => ({
                        ...p,
                        buyPrice: e.target.value ? Number(e.target.value) : null,
                      }))
                    }
                    className="w-full min-h-[44px] px-3 text-xs font-mono text-slate-100 bg-[#090d16] border border-slate-700 rounded-xl focus:outline-none focus:border-violet-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1">Valor Investido (R$)</label>
                <input
                  type="number"
                  step="50"
                  value={tradeDraft.investedAmount ?? ''}
                  onChange={(e) =>
                    setTradeDraft((p) => ({
                      ...p,
                      investedAmount: e.target.value ? Number(e.target.value) : null,
                    }))
                  }
                  className="w-full min-h-[44px] px-3 text-xs font-mono text-slate-100 bg-[#090d16] border border-slate-700 rounded-xl focus:outline-none focus:border-violet-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-800">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Data Venda (VENDI)</label>
                  <input
                    type="date"
                    value={tradeDraft.sellDate}
                    onChange={(e) =>
                      setTradeDraft((p) => ({ ...p, sellDate: e.target.value }))
                    }
                    className="w-full min-h-[44px] px-3 text-xs font-mono text-slate-100 bg-[#090d16] border border-slate-700 rounded-xl focus:outline-none focus:border-sky-400"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Preço Venda (R$)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={tradeDraft.sellPrice ?? ''}
                    onChange={(e) =>
                      setTradeDraft((p) => ({
                        ...p,
                        sellPrice: e.target.value ? Number(e.target.value) : null,
                      }))
                    }
                    className="w-full min-h-[44px] px-3 text-xs font-mono text-slate-100 bg-[#090d16] border border-slate-700 rounded-xl focus:outline-none focus:border-sky-400"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1">Anotações</label>
                <input
                  type="text"
                  value={tradeDraft.notes}
                  onChange={(e) =>
                    setTradeDraft((p) => ({ ...p, notes: e.target.value }))
                  }
                  placeholder="Ex: Entrada parcial na Zona Verde"
                  className="w-full min-h-[44px] px-3 text-xs text-slate-100 bg-[#090d16] border border-slate-700 rounded-xl focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <div className="px-5 py-4 border-t border-slate-800 flex items-center justify-end gap-2.5 pb-safe">
              <button
                type="button"
                onClick={() => setTradeModalRec(null)}
                className="min-h-[44px] px-4 text-xs font-medium text-slate-300 bg-slate-800 hover:bg-slate-700 rounded-xl cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleSaveTrade}
                className="min-h-[44px] px-5 text-xs font-semibold text-slate-950 bg-emerald-500 hover:bg-emerald-400 rounded-xl cursor-pointer"
              >
                Salvar Operação
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
