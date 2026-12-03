export type RiskProfile = 'Conservador' | 'Moderado' | 'Agressivo';

export type CredibilityKey = 'official' | 'tier1' | 'general' | 'rumor';

export type Horizon = 'Diário' | 'Semanal' | 'Mensal';

export type RiskLevel = 'Baixo' | 'Moderado' | 'Alto';

export type FeedbackStatus = 'Pendente' | 'Acertou' | 'Parcial' | 'Errou';

export interface CalibrationSettings {
  wCred: number;
  wSent: number;
  wMacro: number;
  riskProfile: RiskProfile;
}

export interface AutoCollectSettings {
  topic: string;
  intervalMinutes: number;
  lastCollectedAt: string;
}

export interface MacroIndicator {
  symbol: string;
  label: string;
  value: string;
  changePct: number;
  source: string;
}

export interface MarketAsset {
  ticker: string;
  gfSymbol: string;
  name: string;
  assetClass: 'Ação B3' | 'FII' | 'ETF' | 'BDR / Global';
  sector: string;
  currency: 'R$' | 'US$';
  price: number;
  changeDay: number;
  change30d: number;
  change12m: number;
  dy: number;
  plOrPvpLabel: 'P/L' | 'P/VP';
  plOrPvp: number;
  min52w: number;
  max52w: number;
  volatility: number;
  rsi: number;
  beta: number;
  liquidity: string;
  riskLevel: RiskLevel;
  bias: 'Compra' | 'Neutro' | 'Cautela';
  score: number;
  support: number;
  resistance: number;
  summary: string;
  recentNews: string[];
  history252: number[];
}

export interface TradeSchedule {
  buyStartDate: string; // YYYY-MM-DD
  buyEndDate: string;
  sellTargetDate: string;
  sellLimitDate: string;
}

export interface UserTrade {
  buyDate: string;
  buyPrice: number | null;
  investedAmount: number | null;
  sellDate: string;
  sellPrice: number | null;
  notes: string;
}

export interface TradeFeedback {
  status: FeedbackStatus;
  actualReturn: number | null;
  notes: string;
}

export interface Recommendation {
  id: string;
  asset: string;
  sector: string;
  horizon: Horizon;
  action: 'COMPRAR / ENTRAR' | 'AGUARDAR / OBSERVAR' | 'REDUZIR / PROTEGER';
  riskLevel: RiskLevel;
  baseLossProbability: number;
  lossProbability: number;
  gainProbability: number;
  scenarios: {
    optimistic: number;
    base: number;
    pessimistic: number;
  };
  rationale: string;
  schedule: TradeSchedule;
  userTrade: UserTrade;
  feedback: TradeFeedback;
}

export interface NewsAnalysis {
  id: string;
  createdAt: string;
  source: string;
  credibilityKey: CredibilityKey;
  url: string;
  title: string;
  content: string;
  engine: 'Gemini IA' | 'Motor Local';
  influenceScore: number;
  sentimentScore: number; // -100 a +100
  macroImpactScore: number; // 0 a 100
  impactDurationLabel: string;
  impactDecayCurve: number[];
  summary: string;
  recommendations: Recommendation[];
}

export interface FeedItem {
  id: string;
  title: string;
  link: string;
  pubDate: string;
  source: string;
  description: string;
  credibilityKey: CredibilityKey;
}

export interface MacroEvent {
  id: string;
  date: string; // YYYY-MM-DD
  title: string;
  region: 'Brasil' | 'EUA' | 'Global';
  impact: 'Alto' | 'Médio';
  note: string;
}

export interface PulseQuantPayload {
  version: 2;
  savedAt: string;
  calibration: CalibrationSettings;
  autoCollect: AutoCollectSettings;
  macroIndicators: MacroIndicator[];
  marketAssets: MarketAsset[];
  analyses: NewsAnalysis[];
  feedItems: FeedItem[];
}

export interface SupabaseConfig {
  url: string;
  anonKey: string;
  workspaceId: string;
}
