import { FeedItem, MacroIndicator } from '../types/pulsequant';
import { inferCredibilityFromSource } from '../engine/quantEngine';

interface CapacitorPluginRegistry {
  LocalNotifications?: {
    requestPermissions: () => Promise<{ display: string }>;
    schedule: (opts: {
      notifications: Array<{
        id: number;
        title: string;
        body: string;
        schedule?: { at: Date };
      }>;
    }) => Promise<void>;
  };
  App?: {
    addListener: (
      event: 'appUrlOpen',
      cb: (data: { url: string }) => void
    ) =>
      | { remove: () => void | Promise<void> }
      | Promise<{ remove: () => void | Promise<void> }>;
  };
}

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  Plugins?: CapacitorPluginRegistry;
}

function getCapacitor(): CapacitorGlobal | undefined {
  return (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
}

export function isAndroidNative(): boolean {
  const cap = getCapacitor();
  return Boolean(cap?.isNativePlatform?.());
}

export function getApiBaseUrl(): string {
  const configured = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();
  if (configured) {
    return configured.replace(/\/+$/, '');
  }
  return '';
}

export function getRuntimePlatformLabel(): string {
  const cap = getCapacitor();
  if (cap?.isNativePlatform?.()) {
    return `Android Nativo (${cap.getPlatform?.() || 'Capacitor 6'})`;
  }
  return 'Web Preview (Pronto p/ Capacitor 6)';
}

async function fetchWithTimeout(url: string, timeoutMs = 8000): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Dispara notificação local real no Android (@capacitor/local-notifications)
 * ou Notification API no navegador quando permitido.
 */
export async function triggerLocalAlert(
  title: string,
  body: string,
  id = Math.floor(Date.now() % 100000)
): Promise<{ delivered: boolean; channel: 'android' | 'web' | 'in-app' }> {
  const cap = getCapacitor();
  const localNotifs = cap?.Plugins?.LocalNotifications;
  if (isAndroidNative() && localNotifs) {
    try {
      const perm = await localNotifs.requestPermissions();
      if (perm.display === 'granted') {
        await localNotifs.schedule({
          notifications: [
            {
              id,
              title,
              body,
              schedule: { at: new Date(Date.now() + 1000) },
            },
          ],
        });
        return { delivered: true, channel: 'android' };
      }
    } catch {
      // fallback
    }
  }

  if (typeof window !== 'undefined' && 'Notification' in window) {
    try {
      let perm = Notification.permission;
      if (perm === 'default') {
        perm = await Notification.requestPermission();
      }
      if (perm === 'granted') {
        new Notification(title, { body });
        return { delivered: true, channel: 'web' };
      }
    } catch {
      // ignore iframe restrictions
    }
  }

  return { delivered: false, channel: 'in-app' };
}

export function listenAndroidDeepLinks(onUrl: (url: string) => void): () => void {
  const cap = getCapacitor();
  let cleanup: (() => void) | null = null;
  let disposed = false;

  if (isAndroidNative() && cap?.Plugins?.App?.addListener) {
    try {
      const maybeHandle = cap.Plugins.App.addListener('appUrlOpen', (data) => {
        if (data?.url) onUrl(data.url);
      });
      Promise.resolve(maybeHandle)
        .then((handle) => {
          if (!handle || typeof handle.remove !== 'function') return;
          if (disposed) {
            try {
              handle.remove();
            } catch {
              // ignore cleanup errors
            }
          } else {
            cleanup = () => {
              try {
                handle.remove();
              } catch {
                // ignore cleanup errors
              }
            };
          }
        })
        .catch(() => {});
    } catch {
      // ignore native bridge errors so UI never crashes
    }
  }
  return () => {
    disposed = true;
    if (cleanup) cleanup();
  };
}

function parseClientXmlRss(xml: string, fallbackSource: string): FeedItem[] {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xml, 'text/xml');
  if (doc.querySelector('parsererror')) {
    return [];
  }
  const nodes = Array.from(doc.querySelectorAll('item')).slice(0, 12);
  const items: FeedItem[] = [];
  nodes.forEach((node, idx) => {
    const title = (node.querySelector('title')?.textContent || '').trim();
    if (!title) return;
    const link = (node.querySelector('link')?.textContent || '').trim();
    const pubDate = (node.querySelector('pubDate')?.textContent || new Date().toISOString()).trim();
    const source = (node.querySelector('source')?.textContent || fallbackSource).trim();
    const description = (node.querySelector('description')?.textContent || '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    items.push({
      id: `rss-${fallbackSource.slice(0, 3).toLowerCase()}-${Date.now()}-${idx}`,
      title,
      link,
      pubDate,
      source,
      description,
      credibilityKey: inferCredibilityFromSource(source),
    });
  });
  return items;
}

/**
 * Busca indicadores macro:
 * - No Android (CapacitorHttp): direto sem CORS para Brapi (IBOV), AwesomeAPI (USD/BTC) e BCB Série 432 (Selic)
 * - Na Web: via rota Express /api/macro
 */
export async function fetchLiveMacroIndicators(): Promise<MacroIndicator[]> {
  if (!isAndroidNative()) {
    const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/macro`);
    if (!res.ok) throw new Error('Falha ao atualizar indicadores macro.');
    const data = await res.json();
    return (data.indicators || []) as MacroIndicator[];
  }

  const indicators: MacroIndicator[] = [];
  const [ibovRes, fxRes, selicRes] = await Promise.allSettled([
    fetchWithTimeout('https://brapi.dev/api/quote/%5EBVSP'),
    fetchWithTimeout('https://economia.awesomeapi.com.br/json/last/USD-BRL,BTC-USD'),
    fetchWithTimeout('https://api.bcb.gov.br/dados/serie/bcdata.sgs.432/dados/ultimos/1?formato=json'),
  ]);

  if (ibovRes.status === 'fulfilled' && ibovRes.value.ok) {
    try {
      const data = await ibovRes.value.json();
      const q = data?.results?.[0];
      if (q?.regularMarketPrice) {
        indicators.push({
          symbol: 'IBOV',
          label: 'IBOVESPA',
          value: Number(q.regularMarketPrice).toLocaleString('pt-BR', {
            maximumFractionDigits: 0,
          }),
          changePct: Number((q.regularMarketChangePercent ?? 0).toFixed(2)),
          source: 'B3 / Brapi',
        });
      }
    } catch {
      // ignore parse failure
    }
  }

  if (fxRes.status === 'fulfilled' && fxRes.value.ok) {
    try {
      const fx = await fxRes.value.json();
      if (fx?.USDBRL?.bid) {
        indicators.push({
          symbol: 'USD/BRL',
          label: 'DÓLAR',
          value: `R$ ${Number(fx.USDBRL.bid).toFixed(2).replace('.', ',')}`,
          changePct: Number(Number(fx.USDBRL.pctChange ?? 0).toFixed(2)),
          source: 'AwesomeAPI',
        });
      }
      if (fx?.BTCUSD?.bid) {
        indicators.push({
          symbol: 'BTC/USD',
          label: 'BITCOIN',
          value: `US$ ${Number(fx.BTCUSD.bid).toLocaleString('pt-BR', { maximumFractionDigits: 0 })}`,
          changePct: Number(Number(fx.BTCUSD.pctChange ?? 0).toFixed(2)),
          source: 'AwesomeAPI',
        });
      }
    } catch {
      // ignore parse failure
    }
  }

  if (selicRes.status === 'fulfilled' && selicRes.value.ok) {
    try {
      const selic = await selicRes.value.json();
      if (Array.isArray(selic) && selic[0]?.valor) {
        indicators.push({
          symbol: 'SELIC',
          label: 'SELIC META',
          value: `${Number(selic[0].valor).toFixed(2).replace('.', ',')}% a.a.`,
          changePct: 0,
          source: 'BCB Série 432',
        });
      }
    } catch {
      // ignore parse failure
    }
  }
  return indicators;
}

/**
 * Busca notícias RSS:
 * - No Android (CapacitorHttp): direto para Google Notícias Finanças BR e InfoMoney sem proxy
 * - Na Web: via rota Express /api/rss
 */
export async function fetchLiveRssNews(topic: string): Promise<FeedItem[]> {
  if (!isAndroidNative()) {
    const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/rss?q=${encodeURIComponent(topic)}`);
    if (!res.ok) throw new Error('Falha ao coletar feeds RSS.');
    const data = await res.json();
    const rawItems = (data.items || []) as Array<Omit<FeedItem, 'credibilityKey'>>;
    return rawItems.map((item) => ({
      ...item,
      credibilityKey: inferCredibilityFromSource(item.source),
    }));
  }

  const googleUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(
    topic
  )}&hl=pt-BR&gl=BR&ceid=BR:pt-419`;
  const [gRes, iRes] = await Promise.allSettled([
    fetchWithTimeout(googleUrl),
    fetchWithTimeout('https://www.infomoney.com.br/feed/'),
  ]);

  const combined: FeedItem[] = [];
  if (gRes.status === 'fulfilled' && gRes.value.ok) {
    try {
      combined.push(...parseClientXmlRss(await gRes.value.text(), 'Google Notícias BR'));
    } catch {
      // ignore parse failure
    }
  }
  if (iRes.status === 'fulfilled' && iRes.value.ok) {
    try {
      combined.push(...parseClientXmlRss(await iRes.value.text(), 'InfoMoney'));
    } catch {
      // ignore parse failure
    }
  }
  return combined;
}

export async function fetchLiveB3Quote(ticker: string) {
  const clean = ticker.trim().toUpperCase().replace(/[^A-Z0-9^.-]/g, '');
  if (!clean) {
    throw new Error('Informe um ticker B3 válido (ex: PETR4, VALE3, ITUB4).');
  }
  const url = isAndroidNative()
    ? `https://brapi.dev/api/quote/${encodeURIComponent(clean)}?range=3mo&interval=1d`
    : `${getApiBaseUrl()}/api/quote/${encodeURIComponent(clean)}`;

  const res = await fetchWithTimeout(url);
  if (!res.ok) {
    let errMsg = `Não foi possível consultar ${clean} (HTTP ${res.status}).`;
    try {
      const body = await res.json();
      if (body?.error) errMsg = body.error;
    } catch {
      // ignore
    }
    if (res.status === 401 || res.status === 403) {
      errMsg = `A API pública da Brapi exige BRAPI_TOKEN para ${clean} (ativos gratuitos sem token: PETR4, VALE3, ITUB4, MGLU3).`;
    }
    throw new Error(errMsg);
  }
  const data = await res.json();
  return isAndroidNative() ? data?.results?.[0] : data?.quote;
}
