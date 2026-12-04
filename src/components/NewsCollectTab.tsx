import React, { useState } from 'react';
import {
  ExternalLink,
  Loader2,
  Newspaper,
  RefreshCw,
  Send,
  Zap,
} from 'lucide-react';
import {
  AutoCollectSettings,
  CalibrationSettings,
  CredibilityKey,
  FeedItem,
  Horizon,
  NewsAnalysis,
  Recommendation,
} from '../types/pulsequant';
import {
  buildDefaultSchedule,
  computeIIN,
  computePAP,
  CREDIBILITY_MAP,
  runDeterministicAnalysis,
} from '../engine/quantEngine';
import {
  fetchLiveRssNews,
  getApiBaseUrl,
  isAndroidNative,
} from '../services/androidBridge';
import { getTodayISO } from '../data/initialPayload';

interface NewsCollectTabProps {
  autoCollect: AutoCollectSettings;
  calibration: CalibrationSettings;
  feedItems: FeedItem[];
  onUpdateAutoCollect: (next: AutoCollectSettings) => void;
  onUpdateFeedItems: (items: FeedItem[]) => void;
  onAddAnalysis: (analysis: NewsAnalysis) => void;
}

function makeClientId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}-${Date.now()}-${rand}`;
}

export const NewsCollectTab: React.FC<NewsCollectTabProps> = ({
  autoCollect,
  calibration,
  feedItems,
  onUpdateAutoCollect,
  onUpdateFeedItems,
  onAddAnalysis,
}) => {
  const [topic, setTopic] = useState(autoCollect.topic);
  const [isCollecting, setIsCollecting] = useState(false);
  const [collectError, setCollectError] = useState<string | null>(null);

  // Manual import state
  const [manualTitle, setManualTitle] = useState('');
  const [manualSource, setManualSource] = useState('Valor Econômico');
  const [manualCred, setManualCred] = useState<CredibilityKey>('tier1');
  const [manualUrl, setManualUrl] = useState('');
  const [manualContent, setManualContent] = useState('');

  const [analyzingId, setAnalyzingId] = useState<string | null>(null);
  const [analysisFeedback, setAnalysisFeedback] = useState<{
    type: 'ok' | 'err';
    msg: string;
  } | null>(null);

  const handleCollectRss = async () => {
    setCollectError(null);
    setIsCollecting(true);
    try {
      const items = await fetchLiveRssNews(topic);
      onUpdateFeedItems(items);
      onUpdateAutoCollect({
        ...autoCollect,
        topic,
        lastCollectedAt: new Date().toISOString(),
      });
      if (items.length === 0) {
        setCollectError('Nenhuma manchete retornada neste momento pelos feeds RSS.');
      }
    } catch (err) {
      setCollectError(
        err instanceof Error ? err.message : 'Erro ao coletar feeds de notícias.'
      );
    } finally {
      setIsCollecting(false);
    }
  };

  const analyzeWithGemini = async (params: {
    keyId: string;
    title: string;
    content: string;
    source: string;
    url: string;
    credibilityKey: CredibilityKey;
  }) => {
    setAnalysisFeedback(null);

    const apiBase = getApiBaseUrl();
    if (isAndroidNative() && !apiBase) {
      setAnalysisFeedback({
        type: 'err',
        msg: 'No APK Android offline sem VITE_API_BASE_URL configurado, a rota /api/analyze-news não está ativa. Use o botão "Motor Local" (100% offline).',
      });
      return;
    }

    setAnalyzingId(params.keyId);
    try {
      const res = await fetch(`${apiBase}/api/analyze-news`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: params.title,
          content: params.content,
          source: params.source,
          riskProfile: calibration.riskProfile,
        }),
      });
      const rawBody = await res.text();
      let data: { error?: string; analysis?: Record<string, unknown> } = {};
      try {
        data = rawBody ? JSON.parse(rawBody) : {};
      } catch {
        throw new Error(
          res.ok
            ? 'Resposta inválida do servidor de análise IA.'
            : `Servidor retornou HTTP ${res.status}. Tente usar o Motor Local.`
        );
      }
      if (!res.ok) {
        throw new Error(data?.error || `Erro HTTP ${res.status} na análise Gemini.`);
      }

      const todayISO = getTodayISO();
      const raw = data.analysis ?? {};
      const sentimentScore = Number(raw.sentimentScore ?? 0);
      const macroImpactScore = Number(raw.macroImpactScore ?? 65);
      const iin = computeIIN(
        params.credibilityKey,
        sentimentScore,
        macroImpactScore,
        calibration
      );

      let recs: Recommendation[] = (Array.isArray(raw.recommendations)
        ? raw.recommendations
        : []
      ).map((r: Record<string, unknown>, idx: number) => {
        const horizon: Horizon =
          r.horizon === 'Semanal' || r.horizon === 'Mensal' ? r.horizon : 'Diário';
        const baseLoss = Number(r.baseLossProbability ?? 32);
        const pap = computePAP(baseLoss, iin, calibration.riskProfile);
        const action: Recommendation['action'] =
          r.action === 'REDUZIR / PROTEGER' || r.action === 'AGUARDAR / OBSERVAR'
            ? r.action
            : 'COMPRAR / ENTRAR';
        const riskLevel =
          r.riskLevel === 'Baixo' || r.riskLevel === 'Alto' ? r.riskLevel : 'Moderado';

        return {
          id: makeClientId(`rec-${idx}`),
          asset: String(r.asset || 'PETR4').toUpperCase(),
          sector: String(r.sector || 'Mercado B3'),
          horizon,
          action,
          riskLevel,
          baseLossProbability: baseLoss,
          lossProbability: pap.lossProbability,
          gainProbability: pap.gainProbability,
          scenarios: pap.scenarios,
          rationale: String(r.rationale || 'Sinal probabilístico gerado por IA.'),
          schedule: buildDefaultSchedule(horizon, todayISO),
          userTrade: {
            buyDate: '',
            buyPrice: null,
            investedAmount: null,
            sellDate: '',
            sellPrice: null,
            notes: '',
          },
          feedback: { status: 'Pendente', actualReturn: null, notes: '' },
        };
      });

      if (recs.length === 0) {
        const fallback = runDeterministicAnalysis({
          title: params.title,
          content: params.content,
          source: params.source,
          url: params.url,
          credibilityKey: params.credibilityKey,
          calibration,
          todayISO,
        });
        recs = fallback.recommendations;
      }

      const analysis: NewsAnalysis = {
        id: makeClientId('anl'),
        createdAt: new Date().toISOString(),
        source: params.source,
        credibilityKey: params.credibilityKey,
        url: params.url,
        title: params.title,
        content: params.content,
        engine: 'Gemini IA',
        influenceScore: iin,
        sentimentScore,
        macroImpactScore,
        impactDurationLabel: String(raw.impactDurationLabel || '5 a 7 dias úteis'),
        impactDecayCurve:
          Array.isArray(raw.impactDecayCurve) && raw.impactDecayCurve.length >= 5
            ? raw.impactDecayCurve.slice(0, 7).map(Number)
            : [94, 84, 72, 58, 44, 30, 18],
        summary: String(raw.summary || ''),
        recommendations: recs,
      };

      onAddAnalysis(analysis);
      setAnalysisFeedback({
        type: 'ok',
        msg: `Análise Gemini IA adicionada ao Dashboard (IIN ${iin}/100 · ${recs.length} sinal${recs.length > 1 ? 'is' : ''}).`,
      });
      if (params.keyId === 'manual') {
        setManualTitle('');
        setManualContent('');
        setManualUrl('');
      }
    } catch (err) {
      setAnalysisFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Falha na análise Gemini IA.',
      });
    } finally {
      setAnalyzingId(null);
    }
  };

  const analyzeLocally = (params: {
    title: string;
    content: string;
    source: string;
    url: string;
    credibilityKey: CredibilityKey;
    clearManual?: boolean;
  }) => {
    const analysis = runDeterministicAnalysis({
      title: params.title,
      content: params.content,
      source: params.source,
      url: params.url,
      credibilityKey: params.credibilityKey,
      calibration,
      todayISO: getTodayISO(),
    });
    onAddAnalysis(analysis);
    setAnalysisFeedback({
      type: 'ok',
      msg: `Análise pelo Motor Local adicionada ao Dashboard (IIN ${analysis.influenceScore}/100 · ${analysis.recommendations[0]?.asset}).`,
    });
    if (params.clearManual) {
      setManualTitle('');
      setManualContent('');
      setManualUrl('');
    }
  };

  return (
    <div className="space-y-6">
      {analysisFeedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs ${
            analysisFeedback.type === 'ok'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
          }`}
        >
          {analysisFeedback.msg}
        </div>
      )}

      {/* Coletor Automático RSS */}
      <section className="bg-[#0f1623] border border-slate-800 rounded-xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <Newspaper className="w-4 h-4 text-emerald-400" />
              Coleta Direta RSS (Google Notícias Finanças BR + InfoMoney)
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              No Android via CapacitorHttp (sem proxy CORS) e na Web via rota do servidor
            </p>
          </div>
          <span className="text-[11px] font-mono text-slate-500">
            Última coleta: {new Date(autoCollect.lastCollectedAt).toLocaleTimeString('pt-BR')}
          </span>
        </div>

        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="Foco temático (ex: B3 Ibovespa Petrobras Selic)"
            className="flex-1 min-w-[220px] min-h-[44px] px-3.5 text-xs text-slate-100 bg-[#090d16] border border-slate-700 rounded-xl focus:outline-none focus:border-emerald-500"
          />
          <button
            type="button"
            onClick={handleCollectRss}
            disabled={isCollecting}
            className="min-h-[44px] px-4 text-xs font-semibold text-slate-950 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 rounded-xl inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
          >
            {isCollecting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Coletando RSS…
              </>
            ) : (
              <>
                <RefreshCw className="w-4 h-4" />
                Coletar Agora
              </>
            )}
          </button>
        </div>

        {collectError && (
          <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
            {collectError}
          </div>
        )}
      </section>

      {/* Grid: Feed Coletado + Importador Manual */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Feed RSS Classificado */}
        <div className="xl:col-span-7 bg-[#0f1623] border border-slate-800 rounded-xl p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-100">
              Feed Classificado por Credibilidade ({feedItems.length})
            </h3>
          </div>

          {feedItems.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400 space-y-2">
              <p>Clique em &ldquo;Coletar Agora&rdquo; para buscar manchetes reais da B3 e InfoMoney.</p>
            </div>
          ) : (
            <div className="divide-y divide-slate-800">
              {feedItems.map((item) => {
                const cred = CREDIBILITY_MAP[item.credibilityKey];
                const isBusy = analyzingId === item.id;
                return (
                  <div key={item.id} className="py-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-xs font-semibold text-slate-100 leading-snug">
                        {item.title}
                      </div>
                      {item.link && (
                        <a
                          href={item.link}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label="Abrir notícia"
                          className="p-1.5 text-slate-400 hover:text-cyan-300 shrink-0"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                      <span>
                        {item.source} ·{' '}
                        <span className="font-mono text-cyan-300">
                          {cred.label} ({cred.score} pts)
                        </span>
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            analyzeLocally({
                              title: item.title,
                              content: item.description,
                              source: item.source,
                              url: item.link,
                              credibilityKey: item.credibilityKey,
                            })
                          }
                          className="min-h-[36px] px-2.5 text-[11px] font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-lg cursor-pointer"
                        >
                          Motor Local
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            analyzeWithGemini({
                              keyId: item.id,
                              title: item.title,
                              content: item.description,
                              source: item.source,
                              url: item.link,
                              credibilityKey: item.credibilityKey,
                            })
                          }
                          className="min-h-[36px] px-2.5 text-[11px] font-semibold text-slate-950 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                        >
                          {isBusy ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Zap className="w-3 h-3" />
                          )}
                          Analisar IA
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Importador Manual */}
        <div className="xl:col-span-5 bg-[#0f1623] border border-slate-800 rounded-xl p-4 sm:p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-100">
            Importar Notícia / Fato Relevante Manual
          </h3>

          <div className="space-y-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Título da Notícia</label>
              <input
                type="text"
                value={manualTitle}
                onChange={(e) => setManualTitle(e.target.value)}
                placeholder="Ex: Banco do Brasil aprova R$ 2,8 bi em dividendos"
                className="w-full min-h-[44px] px-3 text-xs text-slate-100 bg-[#090d16] border border-slate-700 rounded-xl focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Fonte</label>
                <input
                  type="text"
                  value={manualSource}
                  onChange={(e) => setManualSource(e.target.value)}
                  className="w-full min-h-[44px] px-3 text-xs text-slate-100 bg-[#090d16] border border-slate-700 rounded-xl focus:outline-none focus:border-emerald-500"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Credibilidade</label>
                <select
                  value={manualCred}
                  onChange={(e) => setManualCred(e.target.value as CredibilityKey)}
                  className="w-full min-h-[44px] px-2.5 text-xs text-slate-100 bg-[#090d16] border border-slate-700 rounded-xl cursor-pointer"
                >
                  <option value="official">Oficial / BCB (95)</option>
                  <option value="tier1">Mídia Tier-1 (85)</option>
                  <option value="general">Portal Geral (65)</option>
                  <option value="rumor">Rumor (35)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">URL (opcional)</label>
              <input
                type="url"
                value={manualUrl}
                onChange={(e) => setManualUrl(e.target.value)}
                placeholder="https://..."
                className="w-full min-h-[44px] px-3 text-xs text-slate-100 bg-[#090d16] border border-slate-700 rounded-xl focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Resumo / Texto</label>
              <textarea
                rows={4}
                value={manualContent}
                onChange={(e) => setManualContent(e.target.value)}
                placeholder="Cole o trecho principal do fato relevante ou matéria…"
                className="w-full p-3 text-xs text-slate-100 bg-[#090d16] border border-slate-700 rounded-xl focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                disabled={!manualTitle.trim() || analyzingId === 'manual'}
                onClick={() =>
                  analyzeWithGemini({
                    keyId: 'manual',
                    title: manualTitle.trim(),
                    content: manualContent.trim(),
                    source: manualSource.trim() || 'Manual',
                    url: manualUrl.trim(),
                    credibilityKey: manualCred,
                  })
                }
                className="flex-1 min-h-[44px] px-4 text-xs font-semibold text-slate-950 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 rounded-xl inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {analyzingId === 'manual' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                Analisar com Gemini IA
              </button>

              <button
                type="button"
                disabled={!manualTitle.trim()}
                onClick={() =>
                  analyzeLocally({
                    title: manualTitle.trim(),
                    content: manualContent.trim(),
                    source: manualSource.trim() || 'Manual',
                    url: manualUrl.trim(),
                    credibilityKey: manualCred,
                    clearManual: true,
                  })
                }
                className="min-h-[44px] px-4 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 rounded-xl cursor-pointer"
              >
                Motor Local
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
