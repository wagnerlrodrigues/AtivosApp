import {
  CalibrationSettings,
  CredibilityKey,
  Horizon,
  MarketAsset,
  NewsAnalysis,
  Recommendation,
  RiskProfile,
  TradeSchedule,
} from '../types/pulsequant';

export const CREDIBILITY_MAP: Record<CredibilityKey, { label: string; score: number }> = {
  official: { label: 'Oficial / Regulador', score: 95 },
  tier1: { label: 'Mídia Financeira Tier-1', score: 85 },
  general: { label: 'Portal Geral', score: 65 },
  rumor: { label: 'Rumor / Especulação', score: 35 },
};

export const RISK_PROFILE_FACTOR: Record<RiskProfile, number> = {
  Conservador: 1.15,
  Moderado: 1.0,
  Agressivo: 0.88,
};

export function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

export function formatISODate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysISO(baseISO: string, days: number): string {
  const [y, m, d] = baseISO.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + days);
  return formatISODate(dt);
}

export function diffDaysISO(fromISO: string, toISO: string): number {
  const [y1, m1, d1] = fromISO.split('-').map(Number);
  const [y2, m2, d2] = toISO.split('-').map(Number);
  const t1 = Date.UTC(y1, (m1 || 1) - 1, d1 || 1);
  const t2 = Date.UTC(y2, (m2 || 1) - 1, d2 || 1);
  return Math.round((t2 - t1) / 86_400_000);
}

export function inferCredibilityFromSource(source: string): CredibilityKey {
  const s = source.toLowerCase();
  if (/(bcb|banco central|copom|cvm|fed|tesouro|ibge|ri\b|fato relevante)/.test(s)) {
    return 'official';
  }
  if (/(valor|infomoney|reuters|bloomberg|estad[aã]o|folha|ft|wsj|exame|brazil journal|b3)/.test(s)) {
    return 'tier1';
  }
  if (/(rumor|x\.com|twitter|reddit|telegram|especul)/.test(s)) {
    return 'rumor';
  }
  return 'general';
}

/**
 * Fórmula 3.2: Índice de Influência da Notícia (IIN)
 */
export function computeIIN(
  credibilityKey: CredibilityKey,
  sentimentScore: number,
  macroImpactScore: number,
  cal: CalibrationSettings
): number {
  const cred = CREDIBILITY_MAP[credibilityKey]?.score ?? 65;
  const weightSum = Math.max(1, cal.wCred + cal.wSent + cal.wMacro);
  const iin =
    (cal.wCred * cred + cal.wSent * Math.abs(sentimentScore) + cal.wMacro * macroImpactScore) /
    weightSum;
  return Math.round(clamp(iin, 0, 100));
}

/**
 * Fórmula 3.2: Probabilidade de Perda (PAP) e Ganho
 */
export function computePAP(
  baseLossProbability: number,
  iin: number,
  riskProfile: RiskProfile
): { lossProbability: number; gainProbability: number; scenarios: Recommendation['scenarios'] } {
  const factor = RISK_PROFILE_FACTOR[riskProfile] ?? 1.0;
  const rawPap = baseLossProbability * factor * (1.35 - iin / 200);
  const lossProbability = Math.round(clamp(rawPap, 5, 92));
  const gainProbability = 100 - lossProbability;
  const optimistic = Math.round(gainProbability * 0.56);
  const base = Math.max(0, gainProbability - optimistic);
  return {
    lossProbability,
    gainProbability,
    scenarios: {
      optimistic,
      base,
      pessimistic: lossProbability,
    },
  };
}

export function recalculateAnalyses(
  analyses: NewsAnalysis[],
  cal: CalibrationSettings
): NewsAnalysis[] {
  return analyses.map((anl) => {
    const iin = computeIIN(anl.credibilityKey, anl.sentimentScore, anl.macroImpactScore, cal);
    return {
      ...anl,
      influenceScore: iin,
      recommendations: anl.recommendations.map((rec) => {
        const { lossProbability, gainProbability, scenarios } = computePAP(
          rec.baseLossProbability,
          iin,
          cal.riskProfile
        );
        return {
          ...rec,
          lossProbability,
          gainProbability,
          scenarios,
        };
      }),
    };
  });
}

/**
 * Fórmula 3.3: Padrões por Horizonte a partir de D0
 */
export function buildDefaultSchedule(horizon: Horizon, d0ISO: string): TradeSchedule {
  if (horizon === 'Diário') {
    return {
      buyStartDate: d0ISO,
      buyEndDate: addDaysISO(d0ISO, 2),
      sellTargetDate: addDaysISO(d0ISO, 5),
      sellLimitDate: addDaysISO(d0ISO, 7),
    };
  }
  if (horizon === 'Semanal') {
    return {
      buyStartDate: d0ISO,
      buyEndDate: addDaysISO(d0ISO, 4),
      sellTargetDate: addDaysISO(d0ISO, 10),
      sellLimitDate: addDaysISO(d0ISO, 14),
    };
  }
  return {
    buyStartDate: d0ISO,
    buyEndDate: addDaysISO(d0ISO, 7),
    sellTargetDate: addDaysISO(d0ISO, 22),
    sellLimitDate: addDaysISO(d0ISO, 32),
  };
}

export type CalendarZoneKey =
  | 'pre'
  | 'green'
  | 'mild'
  | 'rising'
  | 'high'
  | 'sell'
  | 'expired';

export interface CalendarDayInfo {
  zone: CalendarZoneKey;
  label: string;
  shortTag: string;
  timingRiskDelta: number;
  bgHex: string;
  textClass: string;
  borderClass: string;
}

/**
 * Fórmula 3.3: Calendário Dinâmico de Risco Progressivo
 */
export function classifyCalendarDay(
  dayISO: string,
  schedule: TradeSchedule
): CalendarDayInfo {
  if (dayISO < schedule.buyStartDate) {
    return {
      zone: 'pre',
      label: 'Pré-Entrada',
      shortTag: 'Pré',
      timingRiskDelta: 5,
      bgHex: '#151d2e',
      textClass: 'text-slate-400',
      borderClass: 'border-slate-800',
    };
  }

  if (dayISO >= schedule.buyStartDate && dayISO <= schedule.buyEndDate) {
    const shortTag =
      dayISO === schedule.buyStartDate
        ? 'Dia 1'
        : dayISO === schedule.buyEndDate
          ? 'Fim Ent.'
          : 'Ideal';
    return {
      zone: 'green',
      label: 'Zona Verde Ideal',
      shortTag,
      timingRiskDelta: 0,
      bgHex: '#10b981',
      textClass: 'text-emerald-950',
      borderClass: 'border-emerald-400/60',
    };
  }

  if (dayISO > schedule.buyEndDate && dayISO < schedule.sellTargetDate) {
    const totalSpan = Math.max(1, diffDaysISO(schedule.buyEndDate, schedule.sellTargetDate));
    const elapsed = diffDaysISO(schedule.buyEndDate, dayISO);
    const r = elapsed / totalSpan;

    if (r <= 0.34) {
      const delta = Math.round(6 + (r / 0.34) * 6);
      return {
        zone: 'mild',
        label: 'Risco Leve',
        shortTag: `+${delta}%`,
        timingRiskDelta: delta,
        bgHex: '#a3e635',
        textClass: 'text-lime-950',
        borderClass: 'border-lime-400/60',
      };
    }

    if (r <= 0.68) {
      const delta = Math.round(13 + ((r - 0.34) / 0.34) * 5);
      return {
        zone: 'rising',
        label: 'Risco Crescente',
        shortTag: `+${delta}%`,
        timingRiskDelta: delta,
        bgHex: '#f59e0b',
        textClass: 'text-amber-950',
        borderClass: 'border-amber-400/60',
      };
    }

    const delta = Math.round(19 + ((r - 0.68) / 0.32) * 5);
    return {
      zone: 'high',
      label: 'Alto Risco de Entrada',
      shortTag: `+${delta}%`,
      timingRiskDelta: delta,
      bgHex: '#f97316',
      textClass: 'text-orange-950',
      borderClass: 'border-orange-400/60',
    };
  }

  if (dayISO >= schedule.sellTargetDate && dayISO <= schedule.sellLimitDate) {
    const shortTag =
      dayISO === schedule.sellTargetDate
        ? 'Alvo'
        : dayISO === schedule.sellLimitDate
          ? 'Limite'
          : 'Venda';
    return {
      zone: 'sell',
      label: 'Janela de Venda / Saque',
      shortTag,
      timingRiskDelta: 26,
      bgHex: '#f43f5e',
      textClass: 'text-white',
      borderClass: 'border-rose-400/70',
    };
  }

  return {
    zone: 'expired',
    label: 'Ciclo Expirado',
    shortTag: 'Expir.',
    timingRiskDelta: 32,
    bgHex: '#991b1b',
    textClass: 'text-red-100',
    borderClass: 'border-red-800/80',
  };
}

export interface PriceConePoint {
  label: string;
  historical?: number;
  base?: number;
  optimistic?: number;
  pessimistic?: number;
}

/**
 * Fórmula 3.4: Projeção Futura Probabilística (Cone de Preços)
 */
export function computePriceProjectionCone(
  asset: MarketAsset,
  horizonDays: 15 | 30 | 90
): {
  points: PriceConePoint[];
  finalBase: number;
  finalOptimistic: number;
  finalPessimistic: number;
  muAnnual: number;
} {
  const p0 = asset.price;
  const sigma = Math.max(0.08, asset.volatility / 100);
  const muAnnual =
    0.55 * ((asset.score - 62) / 100) +
    0.45 * clamp((asset.change30d / 100) * 1.4, -0.25, 0.3);

  const histTail = asset.history252.slice(-18);
  const points: PriceConePoint[] = histTail.map((val, idx) => ({
    label: `D-${histTail.length - idx}`,
    historical: Number(val.toFixed(2)),
  }));

  // Anchor at D0
  points.push({
    label: 'Hoje',
    historical: Number(p0.toFixed(2)),
    base: Number(p0.toFixed(2)),
    optimistic: Number(p0.toFixed(2)),
    pessimistic: Number(p0.toFixed(2)),
  });

  const steps = 6;
  for (let i = 1; i <= steps; i++) {
    const h = Math.round((horizonDays * i) / steps);
    const t = h / 252;
    const sqrtT = Math.sqrt(t);
    const base = p0 * (1 + muAnnual * t);
    const optimistic = p0 * (1 + muAnnual * t + 1.15 * sigma * sqrtT);
    const pessimistic = Math.max(0.1, p0 * (1 + muAnnual * t - 1.15 * sigma * sqrtT));

    points.push({
      label: `+${h}D`,
      base: Number(base.toFixed(2)),
      optimistic: Number(optimistic.toFixed(2)),
      pessimistic: Number(pessimistic.toFixed(2)),
    });
  }

  const last = points[points.length - 1];
  return {
    points,
    finalBase: last.base ?? p0,
    finalOptimistic: last.optimistic ?? p0,
    finalPessimistic: last.pessimistic ?? p0,
    muAnnual,
  };
}

/**
 * RSI(14) real a partir de preços históricos diários
 */
export function computeRsi14(closes: number[]): number {
  if (closes.length < 15) return 50;
  let gains = 0;
  let losses = 0;
  const start = closes.length - 15;
  for (let i = start + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gains += diff;
    else losses += Math.abs(diff);
  }
  const avgGain = gains / 14;
  const avgLoss = losses / 14;
  if (avgLoss === 0) return 85;
  const rs = avgGain / avgLoss;
  return Math.round(100 - 100 / (1 + rs));
}

/**
 * Volatilidade anualizada (%) a partir de preços históricos diários
 */
export function computeAnnualizedVolatility(closes: number[]): number {
  if (closes.length < 5) return 24;
  const returns: number[] = [];
  for (let i = 1; i < closes.length; i++) {
    if (closes[i - 1] > 0 && closes[i] > 0) {
      returns.push(Math.log(closes[i] / closes[i - 1]));
    }
  }
  if (returns.length < 2) return 24;
  const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
  const variance =
    returns.reduce((acc, r) => acc + (r - mean) ** 2, 0) / (returns.length - 1);
  return Math.round(Math.sqrt(variance * 252) * 100);
}

/**
 * Calculadora de Position Sizing & Stop Loss
 */
export function computePositionSizing(
  bankroll: number,
  riskPct: number,
  entryPrice: number,
  stopPrice: number
) {
  const maxRiskAmount = Math.max(0, bankroll * (riskPct / 100));
  const riskPerShare = Math.abs(entryPrice - stopPrice);
  const idealQty = riskPerShare > 0 ? Math.floor(maxRiskAmount / riskPerShare) : 0;
  const totalCapital = idealQty * entryPrice;
  const allocationPct = bankroll > 0 ? (totalCapital / bankroll) * 100 : 0;
  const stopDistancePct = entryPrice > 0 ? (riskPerShare / entryPrice) * 100 : 0;
  return {
    maxRiskAmount,
    riskPerShare,
    idealQty,
    totalCapital,
    allocationPct,
    stopDistancePct,
  };
}

/**
 * Motor Local Determinístico (Offline / Sem cota)
 */
export function runDeterministicAnalysis(params: {
  title: string;
  content: string;
  source: string;
  url: string;
  credibilityKey: CredibilityKey;
  calibration: CalibrationSettings;
  todayISO: string;
}): NewsAnalysis {
  const text = `${params.title} ${params.content}`.toLowerCase();
  const positiveWords = [
    'alta',
    'lucro',
    'dividendo',
    'recorde',
    'crescimento',
    'aprov',
    'corte de juros',
    'supera',
    'compra',
    'avanç',
    'valoriza',
    'otimis',
    'forte',
  ];
  const negativeWords = [
    'queda',
    'prejuízo',
    'risco',
    'inflação',
    'crise',
    'juros altos',
    'rebaix',
    'déficit',
    'recuo',
    'investig',
    'tensão',
    'pressão',
    'desvaloriza',
  ];

  let posCount = 0;
  let negCount = 0;
  for (const w of positiveWords) if (text.includes(w)) posCount++;
  for (const w of negativeWords) if (text.includes(w)) negCount++;

  const rawSent = (posCount - negCount) * 22 + (posCount > 0 ? 18 : -10);
  const sentimentScore = Math.round(clamp(rawSent, -92, 92));
  const macroImpactScore = /(selic|copom|fed|ipca|pib|dólar|fiscal|ibovespa|petróleo)/.test(text)
    ? 82
    : 64;

  const tickerMap: Array<{ regex: RegExp; ticker: string; sector: string }> = [
    { regex: /petrobras|petr4|petróleo|brent/, ticker: 'PETR4', sector: 'Petróleo & Energia' },
    { regex: /vale|vale3|minério/, ticker: 'VALE3', sector: 'Mineração & Siderurgia' },
    { regex: /itaú|itub4|banco/, ticker: 'ITUB4', sector: 'Bancos & Financeiro' },
    { regex: /weg|wege3|indústria|exporta/, ticker: 'WEGE3', sector: 'Bens Industriais' },
    { regex: /banco do brasil|bbas3/, ticker: 'BBAS3', sector: 'Bancos & Financeiro' },
    { regex: /fii|imobiliár|mxrf11|selic|juros/, ticker: 'MXRF11', sector: 'Fundos Imobiliários' },
    { regex: /s&p|fed|eua|dólar|ivvb11/, ticker: 'IVVB11', sector: 'Internacional / ETF' },
  ];

  const matched = tickerMap.find((m) => m.regex.test(text)) ?? {
    ticker: 'PETR4',
    sector: 'Mercado Brasil / B3',
  };

  const horizon: Horizon = macroImpactScore >= 80 ? 'Semanal' : 'Diário';
  const iin = computeIIN(
    params.credibilityKey,
    sentimentScore,
    macroImpactScore,
    params.calibration
  );
  const baseLoss = sentimentScore >= 20 ? 29 : sentimentScore >= -10 ? 44 : 62;
  const pap = computePAP(baseLoss, iin, params.calibration.riskProfile);

  const action: Recommendation['action'] =
    sentimentScore >= 20
      ? 'COMPRAR / ENTRAR'
      : sentimentScore <= -20
        ? 'REDUZIR / PROTEGER'
        : 'AGUARDAR / OBSERVAR';

  const uid =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);

  return {
    id: `anl-${Date.now()}-${uid}`,
    createdAt: new Date().toISOString(),
    source: params.source || 'Fonte Manual',
    credibilityKey: params.credibilityKey,
    url: params.url || '',
    title: params.title,
    content: params.content,
    engine: 'Motor Local',
    influenceScore: iin,
    sentimentScore,
    macroImpactScore,
    impactDurationLabel: horizon === 'Semanal' ? '7 a 10 dias úteis' : '4 a 6 dias úteis',
    impactDecayCurve: [92, 82, 70, 56, 42, 29, 17],
    summary: `Análise determinística local: sentimento ${
      sentimentScore >= 0 ? 'positivo' : 'negativo'
    } (${sentimentScore > 0 ? '+' : ''}${sentimentScore}) com impacto macro de ${macroImpactScore}/100 e foco tático em ${
      matched.ticker
    }.`,
    recommendations: [
      {
        id: `rec-${Date.now()}-${uid}-1`,
        asset: matched.ticker,
        sector: matched.sector,
        horizon,
        action,
        riskLevel: pap.lossProbability > 45 ? 'Alto' : pap.lossProbability > 28 ? 'Moderado' : 'Baixo',
        baseLossProbability: baseLoss,
        lossProbability: pap.lossProbability,
        gainProbability: pap.gainProbability,
        scenarios: pap.scenarios,
        rationale: `Sinal derivado da credibilidade (${
          CREDIBILITY_MAP[params.credibilityKey].score
        } pts) combinada ao viés ${sentimentScore >= 0 ? 'comprador' : 'defensivo'} identificado no texto.`,
        schedule: buildDefaultSchedule(horizon, params.todayISO),
        userTrade: {
          buyDate: '',
          buyPrice: null,
          investedAmount: null,
          sellDate: '',
          sellPrice: null,
          notes: '',
        },
        feedback: {
          status: 'Pendente',
          actualReturn: null,
          notes: '',
        },
      },
    ],
  };
}
