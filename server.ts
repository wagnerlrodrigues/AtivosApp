import 'dotenv/config';
import { createHash } from 'node:crypto';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';

function buildBrapiUrl(tickerPath: string, query = ''): string {
  const token = process.env.BRAPI_TOKEN?.trim();
  const sep = query ? '&' : '';
  const tokenPart = token ? `${sep}token=${encodeURIComponent(token)}` : '';
  const qs = `${query}${tokenPart}`;
  return `https://brapi.dev/api/quote/${tickerPath}${qs ? `?${qs}` : ''}`;
}

function makeRssId(prefix: string, seed: string): string {
  const digest = createHash('sha1').update(seed).digest('hex').slice(0, 14);
  return `${prefix}-${digest}`;
}

async function fetchWithTimeout(url: string, timeoutMs = 8000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'PulseQuant/2.0 (Financial Terminal)',
        Accept: 'application/json, application/xml, text/xml, */*',
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseRssXml(xml: string, fallbackSource: string) {
  const items: Array<{
    title: string;
    link: string;
    pubDate: string;
    source: string;
    description: string;
  }> = [];

  const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
  let match: RegExpExecArray | null;
  while ((match = itemRegex.exec(xml)) !== null && items.length < 15) {
    const block = match[1];
    const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/i);
    const linkMatch = block.match(/<link>([\s\S]*?)<\/link>/i);
    const dateMatch = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i);
    const sourceMatch = block.match(/<source[^>]*>([\s\S]*?)<\/source>/i);
    const descMatch = block.match(/<description>([\s\S]*?)<\/description>/i);

    const title = titleMatch ? decodeXmlEntities(titleMatch[1]) : '';
    const link = linkMatch ? decodeXmlEntities(linkMatch[1]) : '';
    const pubDate = dateMatch ? decodeXmlEntities(dateMatch[1]) : new Date().toISOString();
    const source = sourceMatch ? decodeXmlEntities(sourceMatch[1]) : fallbackSource;
    const description = descMatch ? decodeXmlEntities(descMatch[1]) : '';

    if (title) {
      items.push({ title, link, pubDate, source, description });
    }
  }
  return items;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // 1. Live Macro Indicators (BCB Selic 432 + AwesomeAPI USD/BTC + Brapi IBOV)
  app.get('/api/macro', async (_req, res) => {
    const indicators: Array<{
      symbol: string;
      label: string;
      value: string;
      changePct: number;
      source: string;
    }> = [];

    const [ibovRes, fxRes, selicRes] = await Promise.allSettled([
      fetchWithTimeout(buildBrapiUrl('%5EBVSP')),
      fetchWithTimeout('https://economia.awesomeapi.com.br/json/last/USD-BRL,BTC-USD,BTC-BRL'),
      fetchWithTimeout(
        'https://api.bcb.gov.br/dados/serie/bcdata.sgs.432/dados/ultimos/1?formato=json'
      ),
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
            value: `US$ ${Number(fx.BTCUSD.bid).toLocaleString('pt-BR', {
              maximumFractionDigits: 0,
            })}`,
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
        const item = Array.isArray(selic) ? selic[0] : null;
        if (item?.valor) {
          indicators.push({
            symbol: 'SELIC',
            label: 'SELIC META',
            value: `${Number(item.valor).toFixed(2).replace('.', ',')}% a.a.`,
            changePct: 0,
            source: 'BCB Série 432',
          });
        }
      } catch {
        // ignore parse failure
      }
    }

    res.json({
      fetchedAt: new Date().toISOString(),
      indicators,
    });
  });

  // 2. Live B3 Quote & 3-Month Historical Candles (Brapi)
  app.get('/api/quote/:ticker', async (req, res) => {
    const rawTicker = String(req.params.ticker || '').toUpperCase().replace(/[^A-Z0-9^.-]/g, '');
    if (!rawTicker || rawTicker.length > 14) {
      return res.status(400).json({ error: 'Ticker inválido.' });
    }

    try {
      const response = await fetchWithTimeout(
        buildBrapiUrl(encodeURIComponent(rawTicker), 'range=3mo&interval=1d')
      );
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          return res.status(response.status).json({
            error: `Brapi exige BRAPI_TOKEN no .env para consultar ${rawTicker} (ativos gratuitos sem token: PETR4, VALE3, ITUB4, MGLU3).`,
          });
        }
        return res.status(response.status).json({
          error: `Brapi retornou HTTP ${response.status} para ${rawTicker}.`,
        });
      }
      const data = await response.json();
      const result = data?.results?.[0];
      if (!result) {
        return res.status(404).json({ error: `Ativo ${rawTicker} não encontrado.` });
      }
      return res.json({ quote: result });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao consultar Brapi.';
      return res.status(502).json({ error: msg });
    }
  });

  // 3. Direct RSS Feeds (Google Notícias Finanças BR + InfoMoney)
  app.get('/api/rss', async (req, res) => {
    const topic = String(req.query.q || 'Mercado Financeiro Brasil B3 Ibovespa').slice(0, 120);
    const googleUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(
      topic
    )}&hl=pt-BR&gl=BR&ceid=BR:pt-419`;
    const infoMoneyUrl = 'https://www.infomoney.com.br/feed/';

    const [googleRes, infoRes] = await Promise.allSettled([
      fetchWithTimeout(googleUrl, 8000),
      fetchWithTimeout(infoMoneyUrl, 8000),
    ]);

    const feedItems: Array<{
      id: string;
      title: string;
      link: string;
      pubDate: string;
      source: string;
      description: string;
    }> = [];

    if (googleRes.status === 'fulfilled' && googleRes.value.ok) {
      const xml = await googleRes.value.text();
      for (const item of parseRssXml(xml, 'Google Notícias BR').slice(0, 10)) {
        feedItems.push({
          id: makeRssId('gn', item.link || item.title),
          ...item,
        });
      }
    }

    if (infoRes.status === 'fulfilled' && infoRes.value.ok) {
      const xml = await infoRes.value.text();
      for (const item of parseRssXml(xml, 'InfoMoney').slice(0, 6)) {
        feedItems.push({
          id: makeRssId('im', item.link || item.title),
          ...item,
        });
      }
    }

    res.json({
      fetchedAt: new Date().toISOString(),
      topic,
      items: feedItems,
    });
  });

  // 4. Server-Side Gemini Qualitative Analysis (@google/genai)
  app.post('/api/analyze-news', async (req, res) => {
    const { title, content, source, riskProfile } = req.body ?? {};
    if (!title || typeof title !== 'string') {
      return res.status(400).json({ error: 'Informe ao menos o título da notícia.' });
    }

    if (!process.env.GEMINI_API_KEY) {
      return res.status(503).json({
        error:
          'Chave GEMINI_API_KEY não configurada em Settings > Secrets. Você pode usar o Motor Local Determinístico enquanto isso.',
      });
    }

    try {
      const ai = new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const prompt = [
        `Analise a notícia financeira abaixo para o terminal PulseQuant (Brasil/B3 e Global).`,
        `Perfil de risco do usuário: ${riskProfile || 'Moderado'}.`,
        `Fonte: ${source || 'Não informada'}.`,
        `Título: ${title}`,
        content ? `Conteúdo: ${content}` : '',
        `Retorne sentimento (-100 a +100), impacto macro (0 a 100), duração estimada do impacto, curva de decaimento de 7 dias (7 inteiros decrescentes de 100 a 10), resumo executivo objetivo em português, e 1 a 2 recomendações de ativos (ticker B3 ou global) com horizonte ('Diário', 'Semanal' ou 'Mensal'), ação ('COMPRAR / ENTRAR', 'AGUARDAR / OBSERVAR' ou 'REDUZIR / PROTEGER'), nível de risco ('Baixo', 'Moderado' ou 'Alto'), probabilidade base de perda (10 a 80) e justificativa curta.`,
      ]
        .filter(Boolean)
        .join('\n');

      const response = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              sentimentScore: { type: Type.NUMBER },
              macroImpactScore: { type: Type.NUMBER },
              impactDurationLabel: { type: Type.STRING },
              impactDecayCurve: {
                type: Type.ARRAY,
                items: { type: Type.NUMBER },
              },
              summary: { type: Type.STRING },
              recommendations: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    asset: { type: Type.STRING },
                    sector: { type: Type.STRING },
                    horizon: { type: Type.STRING },
                    action: { type: Type.STRING },
                    riskLevel: { type: Type.STRING },
                    baseLossProbability: { type: Type.NUMBER },
                    rationale: { type: Type.STRING },
                  },
                  required: [
                    'asset',
                    'sector',
                    'horizon',
                    'action',
                    'riskLevel',
                    'baseLossProbability',
                    'rationale',
                  ],
                },
              },
            },
            required: [
              'sentimentScore',
              'macroImpactScore',
              'impactDurationLabel',
              'impactDecayCurve',
              'summary',
              'recommendations',
            ],
          },
        },
      });

      const rawText = (response.text ?? '')
        .trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/, '');
      if (!rawText) {
        return res.status(502).json({ error: 'Gemini retornou uma resposta vazia.' });
      }
      const parsed = JSON.parse(rawText);
      return res.json({ engine: 'Gemini IA', analysis: parsed });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erro ao consultar Gemini API.';
      const status = message.includes('429') ? 429 : 500;
      return res.status(status).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PulseQuant server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
