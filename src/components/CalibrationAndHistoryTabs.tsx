import React, { useMemo, useState } from 'react';
import { Download, Sliders } from 'lucide-react';
import {
  CalibrationSettings,
  CredibilityKey,
  FeedbackStatus,
  NewsAnalysis,
  PulseQuantPayload,
  RiskProfile,
  TradeFeedback,
} from '../types/pulsequant';
import {
  classifyCalendarDay,
  computeIIN,
  computePAP,
  CREDIBILITY_MAP,
  RISK_PROFILE_FACTOR,
} from '../engine/quantEngine';

interface CalibrationTabProps {
  calibration: CalibrationSettings;
  onChangeCalibration: (next: CalibrationSettings) => void;
}

export const CalibrationTab: React.FC<CalibrationTabProps> = ({
  calibration,
  onChangeCalibration,
}) => {
  // Instant simulator inputs
  const [simCred, setSimCred] = useState<CredibilityKey>('tier1');
  const [simSent, setSimSent] = useState(68);
  const [simMacro, setSimMacro] = useState(80);
  const [simBaseLoss, setSimBaseLoss] = useState(28);

  const simIin = computeIIN(simCred, simSent, simMacro, calibration);
  const simPap = computePAP(simBaseLoss, simIin, calibration.riskProfile);

  const profiles: RiskProfile[] = ['Conservador', 'Moderado', 'Agressivo'];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Sliders de Calibração */}
      <div className="lg:col-span-7 bg-[#0f1623] border border-slate-800 rounded-xl p-5 space-y-5">
        <div>
          <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
            <Sliders className="w-4 h-4 text-emerald-400" />
            Calibração de Pesos (IIN) &amp; Perfil de Risco (PAP)
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Alterar os sliders recalcula instantaneamente o IIN e a Probabilidade de Perda (PAP) de todas as análises ativas.
          </p>
        </div>

        <div className="space-y-4">
          {[
            { key: 'wCred' as const, label: 'Peso Credibilidade da Fonte (W_cred)', val: calibration.wCred },
            { key: 'wSent' as const, label: 'Peso Sentimento Direcional (W_sent)', val: calibration.wSent },
            { key: 'wMacro' as const, label: 'Peso Impacto Macroeconômico (W_macro)', val: calibration.wMacro },
          ].map((item) => (
            <div key={item.key} className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-300">{item.label}</span>
                <span className="font-mono font-bold tabular-nums text-emerald-400">
                  {item.val}%
                </span>
              </div>
              <input
                type="range"
                min={5}
                max={80}
                value={item.val}
                onChange={(e) =>
                  onChangeCalibration({
                    ...calibration,
                    [item.key]: Number(e.target.value),
                  })
                }
                className="w-full accent-emerald-500 h-2 bg-slate-800 rounded-lg cursor-pointer"
              />
            </div>
          ))}
        </div>

        <div className="pt-3 border-t border-slate-800 space-y-2">
          <div className="text-xs font-medium text-slate-300">
            Perfil de Risco (Fator Multiplicador PAP)
          </div>
          <div className="grid grid-cols-3 gap-2">
            {profiles.map((prof) => {
              const active = calibration.riskProfile === prof;
              return (
                <button
                  key={prof}
                  type="button"
                  onClick={() => onChangeCalibration({ ...calibration, riskProfile: prof })}
                  className={`min-h-[48px] px-3 py-2 rounded-xl border text-center transition-colors cursor-pointer ${
                    active
                      ? 'bg-emerald-500/15 border-emerald-500 text-emerald-300 font-semibold'
                      : 'bg-[#090d16] border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <div className="text-xs">{prof}</div>
                  <div className="text-[11px] font-mono tabular-nums text-slate-400">
                    F = {RISK_PROFILE_FACTOR[prof].toFixed(2)}x
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Simulador Instantâneo */}
      <div className="lg:col-span-5 bg-[#0f1623] border border-slate-800 rounded-xl p-5 space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-100">Simulador Instantâneo IIN / PAP</h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Teste a sensibilidade da fórmula matemática com parâmetros livres
          </p>
        </div>

        <div className="space-y-3 text-xs">
          <div>
            <label className="block text-slate-400 mb-1">Credibilidade Simulada</label>
            <select
              value={simCred}
              onChange={(e) => setSimCred(e.target.value as CredibilityKey)}
              className="w-full min-h-[44px] px-3 bg-[#090d16] border border-slate-700 rounded-xl text-slate-100 cursor-pointer"
            >
              {(Object.keys(CREDIBILITY_MAP) as CredibilityKey[]).map((k) => (
                <option key={k} value={k}>
                  {CREDIBILITY_MAP[k].label} ({CREDIBILITY_MAP[k].score} pts)
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-slate-400 mb-1">|Sentimento|</label>
              <input
                type="number"
                min={0}
                max={100}
                value={simSent}
                onChange={(e) => setSimSent(Number(e.target.value) || 0)}
                className="w-full min-h-[44px] px-2.5 font-mono tabular-nums bg-[#090d16] border border-slate-700 rounded-xl text-slate-100"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Macro (0–100)</label>
              <input
                type="number"
                min={0}
                max={100}
                value={simMacro}
                onChange={(e) => setSimMacro(Number(e.target.value) || 0)}
                className="w-full min-h-[44px] px-2.5 font-mono tabular-nums bg-[#090d16] border border-slate-700 rounded-xl text-slate-100"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Prob. Base (%)</label>
              <input
                type="number"
                min={5}
                max={90}
                value={simBaseLoss}
                onChange={(e) => setSimBaseLoss(Number(e.target.value) || 0)}
                className="w-full min-h-[44px] px-2.5 font-mono tabular-nums bg-[#090d16] border border-slate-700 rounded-xl text-slate-100"
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2.5 pt-3 border-t border-slate-800 text-center font-mono tabular-nums">
          <div className="p-3 rounded-xl bg-[#090d16] border border-slate-800">
            <div className="text-[11px] font-sans text-slate-400">IIN</div>
            <div className="text-xl font-bold text-cyan-300 mt-1">{simIin}</div>
          </div>
          <div className="p-3 rounded-xl bg-[#090d16] border border-slate-800">
            <div className="text-[11px] font-sans text-slate-400">PAP (Perda)</div>
            <div className="text-xl font-bold text-rose-400 mt-1">{simPap.lossProbability}%</div>
          </div>
          <div className="p-3 rounded-xl bg-[#090d16] border border-slate-800">
            <div className="text-[11px] font-sans text-slate-400">Prob. Ganho</div>
            <div className="text-xl font-bold text-emerald-400 mt-1">{simPap.gainProbability}%</div>
          </div>
        </div>
      </div>
    </div>
  );
};

interface HistoryFeedbackTabProps {
  payload: PulseQuantPayload;
  onUpdateFeedback: (analysisId: string, recId: string, feedback: TradeFeedback) => void;
}

export const HistoryFeedbackTab: React.FC<HistoryFeedbackTabProps> = ({
  payload,
  onUpdateFeedback,
}) => {
  const flatRows = useMemo(() => {
    const list: Array<{
      analysis: NewsAnalysis;
      rec: NewsAnalysis['recommendations'][number];
      enteredInGreen: boolean | null;
    }> = [];
    for (const analysis of payload.analyses) {
      for (const rec of analysis.recommendations) {
        const enteredInGreen = rec.userTrade.buyDate
          ? classifyCalendarDay(rec.userTrade.buyDate, rec.schedule).zone === 'green'
          : null;
        list.push({ analysis, rec, enteredInGreen });
      }
    }
    return list;
  }, [payload.analyses]);

  const auditStats = useMemo(() => {
    const withReturn = flatRows.filter((r) => r.rec.feedback.actualReturn !== null);
    const greenReturns = withReturn
      .filter((r) => r.enteredInGreen === true)
      .map((r) => r.rec.feedback.actualReturn as number);
    const postGreenReturns = withReturn
      .filter((r) => r.enteredInGreen === false)
      .map((r) => r.rec.feedback.actualReturn as number);

    const avg = (arr: number[]) =>
      arr.length > 0 ? arr.reduce((a, b) => a + b, 0) / arr.length : null;

    const evaluated = flatRows.filter((r) => r.rec.feedback.status !== 'Pendente');
    const hits = evaluated.filter(
      (r) => r.rec.feedback.status === 'Acertou' || r.rec.feedback.status === 'Parcial'
    );
    const accuracyPct = evaluated.length > 0 ? Math.round((hits.length / evaluated.length) * 100) : 0;

    return {
      avgGreen: avg(greenReturns),
      avgPostGreen: avg(postGreenReturns),
      accuracyPct,
      evaluatedCount: evaluated.length,
    };
  }, [flatRows]);

  const downloadFile = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportJson = () => {
    downloadFile(
      JSON.stringify(payload, null, 2),
      `pulsequant-workspace-${new Date().toISOString().slice(0, 10)}.json`,
      'application/json'
    );
  };

  const handleExportCsv = () => {
    const header =
      'Ativo,Horizonte,Fonte,IIN,PAP,DataCompra,ZonaEntrada,StatusFeedback,RetornoRealPct';
    const lines = flatRows.map(({ analysis, rec, enteredInGreen }) =>
      [
        rec.asset,
        rec.horizon,
        `"${analysis.source.replace(/"/g, '""')}"`,
        analysis.influenceScore,
        rec.lossProbability,
        rec.userTrade.buyDate || '',
        enteredInGreen === null ? 'SemCompra' : enteredInGreen ? 'ZonaVerde' : 'PosVerde',
        rec.feedback.status,
        rec.feedback.actualReturn ?? '',
      ].join(',')
    );
    downloadFile(
      [header, ...lines].join('\n'),
      `pulsequant-auditoria-${new Date().toISOString().slice(0, 10)}.csv`,
      'text/csv;charset=utf-8'
    );
  };

  return (
    <div className="space-y-6">
      {/* Comparativo de Acurácia & Exportação */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-[#0f1623] border border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-400">Retorno Médio — Zona Verde</div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-emerald-400">
            {auditStats.avgGreen !== null ? `${auditStats.avgGreen >= 0 ? '+' : ''}${auditStats.avgGreen.toFixed(2)}%` : '—'}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">Compras executadas na janela ideal</div>
        </div>

        <div className="bg-[#0f1623] border border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-400">Retorno Médio — Pós-Verde</div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-amber-300">
            {auditStats.avgPostGreen !== null
              ? `${auditStats.avgPostGreen >= 0 ? '+' : ''}${auditStats.avgPostGreen.toFixed(2)}%`
              : '—'}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">Entradas tardias (risco progressivo)</div>
        </div>

        <div className="bg-[#0f1623] border border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-400">Taxa de Acerto Auditada</div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-cyan-300">
            {auditStats.accuracyPct}%
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {auditStats.evaluatedCount} de {flatRows.length} sinais avaliados
          </div>
        </div>
      </div>

      {/* Tabela Editável de Auditoria */}
      <div className="bg-[#0f1623] border border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-100">
            Histórico, Compras &amp; Auditoria de Acurácia
          </h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              className="min-h-[38px] px-3 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              CSV
            </button>
            <button
              type="button"
              onClick={handleExportJson}
              className="min-h-[38px] px-3 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              JSON v2
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#0b101b] border-b border-slate-800 text-slate-400">
                <th className="py-2.5 px-4">Ativo / Horizonte</th>
                <th className="py-2.5 px-4">Fonte / Motor</th>
                <th className="py-2.5 px-4 text-right">IIN / PAP</th>
                <th className="py-2.5 px-4">Timing Compra</th>
                <th className="py-2.5 px-4">Resultado</th>
                <th className="py-2.5 px-4 text-right">Retorno Real (%)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {flatRows.map(({ analysis, rec, enteredInGreen }) => (
                <tr key={rec.id} className="hover:bg-slate-800/20">
                  <td className="py-3 px-4">
                    <div className="font-mono font-bold text-slate-100">{rec.asset}</div>
                    <div className="text-[11px] text-slate-500">{rec.horizon}</div>
                  </td>
                  <td className="py-3 px-4">
                    <div className="text-slate-200">{analysis.source}</div>
                    <div className="text-[11px] text-slate-500">{analysis.engine}</div>
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">
                    <span className="text-cyan-300">{analysis.influenceScore}</span>
                    <span className="text-slate-600"> / </span>
                    <span className="text-rose-400">{rec.lossProbability}%</span>
                  </td>
                  <td className="py-3 px-4">
                    {enteredInGreen === null ? (
                      <span className="text-slate-500">Não operado</span>
                    ) : enteredInGreen ? (
                      <span className="text-emerald-400 font-medium">
                        Zona Verde ({rec.userTrade.buyDate})
                      </span>
                    ) : (
                      <span className="text-amber-400 font-medium">
                        Pós-Verde ({rec.userTrade.buyDate})
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-4">
                    <select
                      value={rec.feedback.status}
                      onChange={(e) =>
                        onUpdateFeedback(analysis.id, rec.id, {
                          ...rec.feedback,
                          status: e.target.value as FeedbackStatus,
                        })
                      }
                      aria-label="Status de auditoria"
                      className="min-h-[36px] px-2.5 bg-[#090d16] border border-slate-700 rounded-lg text-xs text-slate-100 cursor-pointer"
                    >
                      <option value="Pendente">Pendente</option>
                      <option value="Acertou">Acertou</option>
                      <option value="Parcial">Parcial</option>
                      <option value="Errou">Errou</option>
                    </select>
                  </td>
                  <td className="py-3 px-4 text-right">
                    <input
                      type="number"
                      step="0.1"
                      placeholder="0.0"
                      value={rec.feedback.actualReturn ?? ''}
                      onChange={(e) =>
                        onUpdateFeedback(analysis.id, rec.id, {
                          ...rec.feedback,
                          actualReturn: e.target.value === '' ? null : Number(e.target.value),
                        })
                      }
                      className="w-20 min-h-[36px] px-2 text-right font-mono tabular-nums bg-[#090d16] border border-slate-700 rounded-lg text-xs text-slate-100"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
