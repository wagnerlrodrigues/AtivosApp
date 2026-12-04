import React, { useMemo, useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Calendar, Loader2, Search } from 'lucide-react';
import { MarketAsset, RiskLevel } from '../types/pulsequant';
import {
  computeAnnualizedVolatility,
  computePriceProjectionCone,
  computeRsi14,
  diffDaysISO,
} from '../engine/quantEngine';
import { fetchLiveB3Quote } from '../services/androidBridge';
import { getMacroEvents, getTodayISO } from '../data/initialPayload';

interface MarketTabProps {
  assets: MarketAsset[];
  onUpsertAsset: (asset: MarketAsset) => void;
}

const KNOWN_B3_ETFS = new Set(['IVVB11', 'BOVA11', 'SMAL11', 'HASH11', 'BOVV11', 'NASD11', 'DIVO11', 'GOLD11', 'IMAB11']);

export const MarketTab: React.FC<MarketTabProps> = ({ assets, onUpsertAsset }) => {
  const todayISO = getTodayISO();
  const macroEvents = useMemo(() => getMacroEvents(todayISO), [todayISO]);
  const [searchTicker, setSearchTicker] = useState('');
  const [classFilter, setClassFilter] = useState<string>('Todas');
  const [riskFilter, setRiskFilter] = useState<'Todos' | RiskLevel>('Todos');
  const [minDy, setMinDy] = useState<number>(0);
  const [selectedTicker, setSelectedTicker] = useState<string>(assets[0]?.ticker ?? 'PETR4');
  const [coneHorizon, setConeHorizon] = useState<15 | 30 | 90>(30);
  const [isFetchingQuote, setIsFetchingQuote] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);

  const filteredAssets = useMemo(() => {
    return assets.filter((a) => {
      if (classFilter !== 'Todas' && a.assetClass !== classFilter) return false;
      if (riskFilter !== 'Todos' && a.riskLevel !== riskFilter) return false;
      if (a.dy < minDy) return false;
      if (
        searchTicker.trim() &&
        !`${a.ticker} ${a.name} ${a.sector}`
          .toLowerCase()
          .includes(searchTicker.trim().toLowerCase())
      ) {
        return false;
      }
      return true;
    });
  }, [assets, classFilter, riskFilter, minDy, searchTicker]);

  const activeAsset = useMemo(
    () =>
      assets.find((a) => a.ticker === selectedTicker) ?? filteredAssets[0] ?? assets[0],
    [assets, filteredAssets, selectedTicker]
  );

  const cone = useMemo(
    () => (activeAsset ? computePriceProjectionCone(activeAsset, coneHorizon) : null),
    [activeAsset, coneHorizon]
  );

  const handleLiveTickerLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    const ticker = searchTicker.trim().toUpperCase();
    if (!ticker) return;
    setQuoteError(null);
    setIsFetchingQuote(true);
    try {
      const q = await fetchLiveB3Quote(ticker);
      if (!q?.regularMarketPrice) {
        throw new Error(`Cotação indisponível para ${ticker}.`);
      }

      const hist: number[] = Array.isArray(q.historicalDataPrice)
        ? q.historicalDataPrice
            .map((p: { close?: number }) => Number(p.close))
            .filter((n: number) => Number.isFinite(n) && n > 0)
        : [];
      const price = Number(q.regularMarketPrice);
      const rsi = hist.length >= 15 ? computeRsi14(hist) : 52;
      const volatility = hist.length >= 5 ? computeAnnualizedVolatility(hist) : 26;
      const first30 = hist.length >= 21 ? hist[hist.length - 21] : price;
      const change30d = first30 > 0 ? Number((((price - first30) / first30) * 100).toFixed(2)) : 0;

      const existing = assets.find((a) => a.ticker === ticker);
      const inferredClass: MarketAsset['assetClass'] =
        existing?.assetClass ??
        (KNOWN_B3_ETFS.has(ticker)
          ? 'ETF'
          : ticker.endsWith('34') || ticker.endsWith('35')
            ? 'BDR / Global'
            : ticker.endsWith('11')
              ? 'FII'
              : 'Ação B3');
      const updated: MarketAsset = {
        ticker,
        gfSymbol: `${ticker}:BVMF`,
        name: q.longName || q.shortName || existing?.name || ticker,
        assetClass: inferredClass,
        sector: existing?.sector ?? 'Mercado B3',
        currency: existing?.currency ?? 'R$',
        price: Number(price.toFixed(2)),
        changeDay: Number((q.regularMarketChangePercent ?? 0).toFixed(2)),
        change30d,
        change12m: existing?.change12m ?? 0,
        dy: existing?.dy ?? 0,
        plOrPvpLabel: existing?.plOrPvpLabel ?? (inferredClass === 'FII' ? 'P/VP' : 'P/L'),
        plOrPvp: q.priceEarnings ? Number(Number(q.priceEarnings).toFixed(2)) : existing?.plOrPvp ?? 0,
        min52w: Number((q.fiftyTwoWeekLow ?? price * 0.82).toFixed(2)),
        max52w: Number((q.fiftyTwoWeekHigh ?? price * 1.18).toFixed(2)),
        volatility,
        rsi,
        beta: existing?.beta ?? 1.0,
        liquidity: existing?.liquidity ?? 'Ao vivo via Brapi',
        riskLevel: volatility > 34 ? 'Alto' : volatility > 20 ? 'Moderado' : 'Baixo',
        bias: rsi < 42 ? 'Compra' : rsi > 70 ? 'Cautela' : 'Neutro',
        score: Math.min(95, Math.max(45, Math.round(70 + (55 - rsi) * 0.4 + change30d * 0.8))),
        support: Number((price * 0.94).toFixed(2)),
        resistance: Number((price * 1.07).toFixed(2)),
        summary: `Cotação ao vivo atualizada via Brapi com RSI(14) = ${rsi} e volatilidade anualizada de ${volatility}%.`,
        recentNews: existing?.recentNews ?? ['Cotação sincronizada em tempo real via Brapi.'],
        history252: hist.length >= 6 ? hist : existing?.history252 ?? [price * 0.96, price * 0.98, price],
      };

      onUpsertAsset(updated);
      setSelectedTicker(ticker);
      setSearchTicker('');
    } catch (err) {
      setQuoteError(err instanceof Error ? err.message : 'Erro ao consultar Brapi.');
    } finally {
      setIsFetchingQuote(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Barra de Busca Ao Vivo + Filtros */}
      <div className="bg-[#0f1623] border border-slate-800 rounded-xl p-4 space-y-3">
        <form onSubmit={handleLiveTickerLookup} className="flex flex-wrap gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTicker}
              onChange={(e) => setSearchTicker(e.target.value)}
              placeholder="Buscar ou atualizar ticker B3 ao vivo (ex: PETR4, MGLU3, HGLG11)…"
              className="w-full min-h-[44px] pl-9 pr-3 text-xs text-slate-100 bg-[#090d16] border border-slate-700 rounded-xl focus:outline-none focus:border-emerald-500"
            />
          </div>
          <button
            type="submit"
            disabled={isFetchingQuote || !searchTicker.trim()}
            className="min-h-[44px] px-4 text-xs font-semibold text-slate-950 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            {isFetchingQuote ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Buscando…
              </>
            ) : (
              'Cotar ao Vivo (Brapi)'
            )}
          </button>
        </form>

        {quoteError && (
          <div className="p-2.5 text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg">
            {quoteError}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            aria-label="Filtrar classe"
            className="min-h-[40px] px-3 bg-[#090d16] border border-slate-700 rounded-lg text-slate-200 cursor-pointer"
          >
            <option value="Todas">Classe: Todas</option>
            <option value="Ação B3">Ação B3</option>
            <option value="FII">FII</option>
            <option value="ETF">ETF</option>
          </select>

          <select
            value={riskFilter}
            onChange={(e) => setRiskFilter(e.target.value as 'Todos' | RiskLevel)}
            aria-label="Filtrar risco"
            className="min-h-[40px] px-3 bg-[#090d16] border border-slate-700 rounded-lg text-slate-200 cursor-pointer"
          >
            <option value="Todos">Risco: Todos</option>
            <option value="Baixo">Baixo</option>
            <option value="Moderado">Moderado</option>
            <option value="Alto">Alto</option>
          </select>

          <select
            value={minDy}
            onChange={(e) => setMinDy(Number(e.target.value))}
            aria-label="Filtrar DY mínimo"
            className="min-h-[40px] px-3 bg-[#090d16] border border-slate-700 rounded-lg text-slate-200 cursor-pointer"
          >
            <option value={0}>DY Mínimo: Qualquer</option>
            <option value={6}>DY &ge; 6%</option>
            <option value={10}>DY &ge; 10%</option>
          </select>
        </div>
      </div>

      {/* Lista de Ativos + Painel Técnico & Cone de Projeção */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className="xl:col-span-5 space-y-2.5">
          {filteredAssets.length === 0 ? (
            <div className="bg-[#0f1623] border border-slate-800 rounded-xl p-6 text-center text-xs text-slate-400">
              Nenhum ativo corresponde aos filtros. Use a busca acima para cotar qualquer ticker B3 ao vivo.
            </div>
          ) : (
            filteredAssets.map((asset) => {
              const isSelected = activeAsset?.ticker === asset.ticker;
              return (
                <button
                  key={asset.ticker}
                  type="button"
                  onClick={() => setSelectedTicker(asset.ticker)}
                  className={`w-full text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[#131c2e] border-emerald-500/70'
                      : 'bg-[#0f1623] border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-sm text-slate-100">
                          {asset.ticker}
                        </span>
                        <span className="text-xs text-slate-400">{asset.name}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {asset.assetClass} · {asset.sector} · DY {asset.dy.toFixed(1)}%
                      </div>
                    </div>
                    <div className="text-right font-mono tabular-nums">
                      <div className="text-sm font-bold text-slate-100">
                        {asset.currency} {asset.price.toFixed(2).replace('.', ',')}
                      </div>
                      <div
                        className={`text-xs ${
                          asset.changeDay >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {asset.changeDay >= 0 ? '+' : ''}
                        {asset.changeDay.toFixed(2)}%
                      </div>
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Painel Técnico + Cone Probabilístico */}
        {activeAsset && cone && (
          <div className="xl:col-span-7 space-y-5">
            <div className="bg-[#0f1623] border border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg font-bold font-mono text-slate-100">
                      {activeAsset.ticker}
                    </h2>
                    <span className="text-xs text-slate-400">{activeAsset.gfSymbol}</span>
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">{activeAsset.summary}</p>
                </div>
                <div className="text-right font-mono tabular-nums">
                  <div className="text-xl font-bold text-slate-100">
                    {activeAsset.currency} {activeAsset.price.toFixed(2).replace('.', ',')}
                  </div>
                  <div className="text-xs text-emerald-400">
                    Score {activeAsset.score}/100 · Viés {activeAsset.bias}
                  </div>
                </div>
              </div>

              {/* Grade de Indicadores Técnicos */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-800 text-xs font-mono tabular-nums">
                <div>
                  <span className="text-slate-500 block font-sans">DY / {activeAsset.plOrPvpLabel}</span>
                  <span className="text-slate-100 font-semibold">
                    {activeAsset.dy.toFixed(1)}% · {activeAsset.plOrPvp.toFixed(1)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block font-sans">RSI (14) / Beta</span>
                  <span className="text-slate-100 font-semibold">
                    {activeAsset.rsi} · β {activeAsset.beta.toFixed(2)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block font-sans">Volatilidade Anual</span>
                  <span className="text-amber-300 font-semibold">{activeAsset.volatility}%</span>
                </div>
                <div>
                  <span className="text-slate-500 block font-sans">Suporte / Resistência</span>
                  <span className="text-cyan-300 font-semibold">
                    {activeAsset.support.toFixed(2)} / {activeAsset.resistance.toFixed(2)}
                  </span>
                </div>
              </div>

              {/* Cone de Projeção Probabilística */}
              <div className="pt-3 border-t border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-100">
                      Cone de Projeção Probabilística
                    </h3>
                    <p className="text-[11px] text-slate-400 font-mono tabular-nums">
                      Otimista: {activeAsset.currency} {cone.finalOptimistic.toFixed(2)} · Base: {activeAsset.currency}{' '}
                      {cone.finalBase.toFixed(2)} · Pessimista: {activeAsset.currency}{' '}
                      {cone.finalPessimistic.toFixed(2)}
                    </p>
                  </div>

                  <div className="flex items-center gap-1 p-1 bg-[#090d16] border border-slate-800 rounded-lg">
                    {([15, 30, 90] as const).map((h) => (
                      <button
                        key={h}
                        type="button"
                        onClick={() => setConeHorizon(h)}
                        className={`min-h-[36px] px-2.5 text-xs font-mono rounded-md cursor-pointer ${
                          coneHorizon === h
                            ? 'bg-cyan-400 text-slate-950 font-bold'
                            : 'text-slate-400 hover:text-slate-100'
                        }`}
                      >
                        +{h}D
                      </button>
                    ))}
                  </div>
                </div>

                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={cone.points}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                      <XAxis dataKey="label" stroke="#64748b" fontSize={10} />
                      <YAxis
                        domain={['auto', 'auto']}
                        stroke="#64748b"
                        fontSize={11}
                        tickFormatter={(v) => `${activeAsset.currency}${v}`}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#090d16',
                          borderColor: '#1e293b',
                          borderRadius: '8px',
                          fontSize: '12px',
                        }}
                      />
                      <Line
                        type="monotone"
                        dataKey="historical"
                        name="Histórico"
                        stroke="#94a3b8"
                        strokeWidth={2}
                        dot={false}
                      />
                      <Line
                        type="monotone"
                        dataKey="optimistic"
                        name="Otimista"
                        stroke="#10b981"
                        strokeWidth={2}
                        strokeDasharray="4 4"
                        dot={false}
                      />
                      <Line
                        type="monotone"
                        dataKey="base"
                        name="Base"
                        stroke="#22d3ee"
                        strokeWidth={2}
                        dot={false}
                      />
                      <Line
                        type="monotone"
                        dataKey="pessimistic"
                        name="Pessimista"
                        stroke="#f43f5e"
                        strokeWidth={2}
                        strokeDasharray="4 4"
                        dot={false}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>

            {/* Agenda de Eventos Macro */}
            <div className="bg-[#0f1623] border border-slate-800 rounded-xl p-4 sm:p-5 space-y-3">
              <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                <Calendar className="w-4 h-4 text-cyan-400" />
                Agenda de Eventos Macro
              </h3>
              <div className="divide-y divide-slate-800">
                {macroEvents.map((ev) => {
                  const daysAway = diffDaysISO(todayISO, ev.date);
                  return (
                    <div key={ev.id} className="py-2.5 flex items-start justify-between gap-3">
                      <div>
                        <div className="text-xs font-semibold text-slate-100">{ev.title}</div>
                        <div className="text-[11px] text-slate-400 mt-0.5">{ev.note}</div>
                      </div>
                      <div className="text-right shrink-0 font-mono tabular-nums">
                        <div className="text-xs text-slate-200">{ev.date}</div>
                        <div
                          className={`text-[11px] ${
                            daysAway <= 3 ? 'text-amber-400 font-semibold' : 'text-slate-500'
                          }`}
                        >
                          {daysAway <= 0 ? 'Hoje' : `em ${daysAway}d`} · {ev.region}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
