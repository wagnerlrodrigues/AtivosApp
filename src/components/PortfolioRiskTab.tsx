import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, Calculator } from 'lucide-react';
import { MarketAsset, NewsAnalysis } from '../types/pulsequant';
import { classifyCalendarDay, computePositionSizing } from '../engine/quantEngine';
import { getTodayISO } from '../data/initialPayload';

interface PortfolioRiskTabProps {
  analyses: NewsAnalysis[];
  marketAssets: MarketAsset[];
}

export const PortfolioRiskTab: React.FC<PortfolioRiskTabProps> = ({
  analyses,
  marketAssets,
}) => {
  const todayISO = getTodayISO();
  // Position Sizing & Stop Loss Calculator state
  const [bankroll, setBankroll] = useState(25000);
  const [riskPct, setRiskPct] = useState(1.5);
  const [entryPrice, setEntryPrice] = useState(37.9);
  const [stopPrice, setStopPrice] = useState(35.8);

  const positions = useMemo(() => {
    const rows: Array<{
      id: string;
      asset: string;
      assetClass: string;
      sector: string;
      buyDate: string;
      buyPrice: number;
      currentPrice: number;
      invested: number;
      currentValue: number;
      pnl: number;
      pnlPct: number;
      zoneLabel: string;
      isClosed: boolean;
    }> = [];

    for (const anl of analyses) {
      for (const rec of anl.recommendations) {
        if (!rec.userTrade.buyDate || !rec.userTrade.buyPrice || !rec.userTrade.investedAmount) {
          continue;
        }
        const market = marketAssets.find((m) => m.ticker === rec.asset);
        const currentPrice = rec.userTrade.sellPrice ?? market?.price ?? rec.userTrade.buyPrice;
        const qty = rec.userTrade.investedAmount / rec.userTrade.buyPrice;
        const currentValue = qty * currentPrice;
        const pnl = currentValue - rec.userTrade.investedAmount;
        const pnlPct = (pnl / rec.userTrade.investedAmount) * 100;
        const zone = classifyCalendarDay(todayISO, rec.schedule);

        rows.push({
          id: rec.id,
          asset: rec.asset,
          assetClass: market?.assetClass ?? 'Ação B3',
          sector: rec.sector,
          buyDate: rec.userTrade.buyDate,
          buyPrice: rec.userTrade.buyPrice,
          currentPrice,
          invested: rec.userTrade.investedAmount,
          currentValue,
          pnl,
          pnlPct,
          zoneLabel: rec.userTrade.sellDate ? 'Encerrada' : zone.label,
          isClosed: Boolean(rec.userTrade.sellDate),
        });
      }
    }
    return rows;
  }, [analyses, marketAssets, todayISO]);

  const totals = useMemo(() => {
    const openPositions = positions.filter((p) => !p.isClosed);
    const activeBasis = openPositions.length > 0 ? openPositions : positions;
    const invested = positions.reduce((a, p) => a + p.invested, 0);
    const current = positions.reduce((a, p) => a + p.currentValue, 0);
    const activeCurrent = activeBasis.reduce((a, p) => a + p.currentValue, 0);
    const pnl = current - invested;
    const pnlPct = invested > 0 ? (pnl / invested) * 100 : 0;

    // Allocation by asset class (prioriza posições abertas)
    const byClassMap = new Map<string, number>();
    for (const p of activeBasis) {
      byClassMap.set(p.assetClass, (byClassMap.get(p.assetClass) ?? 0) + p.currentValue);
    }
    const allocationData = Array.from(byClassMap.entries()).map(([name, value]) => ({
      name,
      value: Number(value.toFixed(2)),
      pct: activeCurrent > 0 ? Number(((value / activeCurrent) * 100).toFixed(1)) : 0,
    }));

    // Concentration alert (> 40% aggregated by ticker across OPEN positions)
    const openByTicker = new Map<string, number>();
    const openTotal = openPositions.reduce((a, p) => a + p.currentValue, 0);
    for (const p of openPositions) {
      openByTicker.set(p.asset, (openByTicker.get(p.asset) ?? 0) + p.currentValue);
    }
    let maxAsset = '';
    let maxVal = 0;
    for (const [ticker, val] of openByTicker.entries()) {
      if (val > maxVal) {
        maxAsset = ticker;
        maxVal = val;
      }
    }
    const maxConcentrationPct = openTotal > 0 ? (maxVal / openTotal) * 100 : 0;

    return {
      invested,
      current,
      pnl,
      pnlPct,
      openCount: openPositions.length,
      allocationData,
      concentrationWarning:
        maxConcentrationPct > 40
          ? `${maxAsset} representa ${maxConcentrationPct.toFixed(1)}% da carteira aberta (limite sugerido: 40%).`
          : null,
    };
  }, [positions]);

  const sizing = useMemo(
    () => computePositionSizing(bankroll, riskPct, entryPrice, stopPrice),
    [bankroll, riskPct, entryPrice, stopPrice]
  );

  const fmtBRL = (val: number) =>
    val.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

  const BAR_COLORS = ['#10b981', '#22d3ee', '#8b5cf6', '#f59e0b'];

  return (
    <div className="space-y-6">
      {/* KPIs da Carteira */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[#0f1623] border border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-400">Capital Alocado</div>
          <div className="mt-1.5 text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-100">
            {fmtBRL(totals.invested)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {totals.openCount} abertas · {positions.length} registradas
          </div>
        </div>

        <div className="bg-[#0f1623] border border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-400">Marcado a Mercado</div>
          <div className="mt-1.5 text-xl sm:text-2xl font-bold font-mono tabular-nums text-cyan-300">
            {fmtBRL(totals.current)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">Valor atual estimado</div>
        </div>

        <div className="bg-[#0f1623] border border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-400">Lucro / Prejuízo (P&amp;L)</div>
          <div
            className={`mt-1.5 text-xl sm:text-2xl font-bold font-mono tabular-nums ${
              totals.pnl >= 0 ? 'text-emerald-400' : 'text-rose-400'
            }`}
          >
            {totals.pnl >= 0 ? '+' : ''}
            {fmtBRL(totals.pnl)}
          </div>
          <div
            className={`mt-1 text-[11px] font-mono tabular-nums ${
              totals.pnlPct >= 0 ? 'text-emerald-400' : 'text-rose-400'
            }`}
          >
            {totals.pnlPct >= 0 ? '+' : ''}
            {totals.pnlPct.toFixed(2)}%
          </div>
        </div>

        <div className="bg-[#0f1623] border border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-400">Risco Calculado / Trade</div>
          <div className="mt-1.5 text-xl sm:text-2xl font-bold font-mono tabular-nums text-amber-300">
            {fmtBRL(sizing.maxRiskAmount)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
            {riskPct}% sobre banca de {fmtBRL(bankroll)}
          </div>
        </div>
      </section>

      {/* Alerta de Concentração */}
      {totals.concentrationWarning && (
        <div className="flex items-start gap-3 p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold text-amber-300">Alerta de Concentração: </span>
            {totals.concentrationWarning}
          </div>
        </div>
      )}

      {/* Alocação + Calculadora de Position Sizing */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Gráfico de Alocação por Classe */}
        <div className="lg:col-span-5 bg-[#0f1623] border border-slate-800 rounded-xl p-4 sm:p-5">
          <h2 className="text-sm font-semibold text-slate-100 mb-3">
            Alocação por Classe de Ativo
          </h2>
          {totals.allocationData.length === 0 ? (
            <div className="h-52 flex items-center justify-center text-xs text-slate-500">
              Registre compras na Aba 1 para visualizar a distribuição.
            </div>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={totals.allocationData} layout="vertical" margin={{ left: 10 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" horizontal={false} />
                  <XAxis type="number" stroke="#64748b" fontSize={11} unit="%" domain={[0, 100]} />
                  <YAxis type="category" dataKey="name" stroke="#cbd5e1" fontSize={11} width={108} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#090d16',
                      borderColor: '#1e293b',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                    formatter={(val: unknown) => [`${val}%`, 'Peso']}
                  />
                  <Bar dataKey="pct" radius={[0, 6, 6, 0]} barSize={22}>
                    {totals.allocationData.map((entry, idx) => (
                      <Cell key={entry.name} fill={BAR_COLORS[idx % BAR_COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Calculadora de Position Sizing & Stop Loss */}
        <div className="lg:col-span-7 bg-[#0f1623] border border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                <Calculator className="w-4 h-4 text-emerald-400" />
                Calculadora de Position Sizing &amp; Stop Loss
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Qtd Ideal = (Banca × %Risco) ÷ |Entrada − Stop|
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Banca Total (R$)</label>
              <input
                type="number"
                value={bankroll}
                onChange={(e) => setBankroll(Number(e.target.value) || 0)}
                className="w-full min-h-[44px] px-3 text-xs font-mono tabular-nums text-slate-100 bg-[#090d16] border border-slate-700 rounded-xl focus:outline-none focus:border-emerald-500"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Risco / Trade (%)</label>
              <input
                type="number"
                step="0.25"
                value={riskPct}
                onChange={(e) => setRiskPct(Number(e.target.value) || 0)}
                className="w-full min-h-[44px] px-3 text-xs font-mono tabular-nums text-slate-100 bg-[#090d16] border border-slate-700 rounded-xl focus:outline-none focus:border-emerald-500"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Entrada (R$)</label>
              <input
                type="number"
                step="0.05"
                value={entryPrice}
                onChange={(e) => setEntryPrice(Number(e.target.value) || 0)}
                className="w-full min-h-[44px] px-3 text-xs font-mono tabular-nums text-slate-100 bg-[#090d16] border border-slate-700 rounded-xl focus:outline-none focus:border-emerald-500"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Stop Loss (R$)</label>
              <input
                type="number"
                step="0.05"
                value={stopPrice}
                onChange={(e) => setStopPrice(Number(e.target.value) || 0)}
                className="w-full min-h-[44px] px-3 text-xs font-mono tabular-nums text-slate-100 bg-[#090d16] border border-slate-700 rounded-xl focus:outline-none focus:border-rose-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-800">
            <div>
              <div className="text-[11px] text-slate-400">Risco Máximo</div>
              <div className="text-base font-mono font-bold tabular-nums text-rose-400 mt-0.5">
                {fmtBRL(sizing.maxRiskAmount)}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">Qtd Ideal</div>
              <div className="text-base font-mono font-bold tabular-nums text-emerald-400 mt-0.5">
                {sizing.idealQty} un.
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">Capital Alocado</div>
              <div className="text-base font-mono font-bold tabular-nums text-slate-100 mt-0.5">
                {fmtBRL(sizing.totalCapital)}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">Peso / Stop</div>
              <div className="text-base font-mono font-bold tabular-nums text-cyan-300 mt-0.5">
                {sizing.allocationPct.toFixed(1)}% · -{sizing.stopDistancePct.toFixed(1)}%
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Tabela de Posições Registradas */}
      <div className="bg-[#0f1623] border border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-100">Posições em Carteira</h2>
          <span className="text-xs text-slate-400">Sincronizadas com o Calendário</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#0b101b] border-b border-slate-800 text-slate-400">
                <th className="py-2.5 px-4">Ativo</th>
                <th className="py-2.5 px-4">Entrada</th>
                <th className="py-2.5 px-4 text-right">Preço Compra</th>
                <th className="py-2.5 px-4 text-right">Atual</th>
                <th className="py-2.5 px-4 text-right">Alocado</th>
                <th className="py-2.5 px-4 text-right">P&amp;L</th>
                <th className="py-2.5 px-4">Status Ciclo</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {positions.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500">
                    Nenhuma posição registrada ainda. Clique em um dia no Calendário para marcar COMPREI.
                  </td>
                </tr>
              ) : (
                positions.map((pos) => (
                  <tr key={pos.id} className="hover:bg-slate-800/30">
                    <td className="py-3 px-4">
                      <div className="font-mono font-bold text-slate-100">{pos.asset}</div>
                      <div className="text-[11px] text-slate-500">{pos.assetClass}</div>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-300">
                      {pos.buyDate}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-300">
                      {fmtBRL(pos.buyPrice)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-100">
                      {fmtBRL(pos.currentPrice)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-300">
                      {fmtBRL(pos.invested)}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono tabular-nums font-semibold ${
                        pos.pnl >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {pos.pnl >= 0 ? '+' : ''}
                      {fmtBRL(pos.pnl)} ({pos.pnlPct >= 0 ? '+' : ''}
                      {pos.pnlPct.toFixed(2)}%)
                    </td>
                    <td className="py-3 px-4 text-slate-300">{pos.zoneLabel}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
