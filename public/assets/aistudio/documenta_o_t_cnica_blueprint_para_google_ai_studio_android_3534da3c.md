# PulseQuant — Documentação Técnica Completa & Blueprint para Conversão Android (Google AI Studio)

> **Objetivo deste documento:** Servir como especificação arquitetural, funcional e de dados para que uma IA no **Google AI Studio** compreenda integralmente o projeto **PulseQuant** e gere ou evolua sua versão **Android** (via **Capacitor + WebView Nativa** ou reescrita nativa em **Kotlin / Jetpack Compose**), preservando compatibilidade total com o banco de dados **Supabase** e as APIs financeiras existentes.

---

## 1. Visão Geral do Produto

O **PulseQuant** é um terminal pessoal de inteligência de mercado financeiro focado na coleta de notícias, análise probabilística de impacto, definição de **janelas temporais de entrada e saída (Calendário Dinâmico de Risco)**, gestão de carteira e auditoria comparativa de acurácia.

* **Público/Uso:** Ferramenta pessoal de apoio à decisão e estudo estatístico de *timing* de mercado (Brasil/B3 e Global).
* **Identidade Visual:** Dark Mode financeiro (`#090d16` fundo principal, `#0f1623` painéis, `#10b981` verde esmeralda para sinais positivos/janela ideal, `#22d3ee` ciano para o dia atual, `#f43f5e` vermelho/rosa para risco de perda e janela de venda, `#8b5cf6` violeta para operações do usuário).
* **Arquitetura Atual:** Single-Page Application (`pulsequant.html`) com persistência híbrida (`localStorage` + **Supabase PostgreSQL**), empacotável para Android via **Capacitor** (`capacitor.config.json`) e complementada por uma **Supabase Edge Function** (`supabase/functions/auto-collect/index.ts`).

---

## 2. Arquitetura de Dados & Persistência (Supabase + Local)

### 2.1. Tabela PostgreSQL (`public.pulsequant_workspaces`)
Para que a versão Android sincronize perfeitamente com a versão Web/GitHub Pages, ela deve ler e gravar na mesma tabela no Supabase:

```sql
create table if not exists public.pulsequant_workspaces (
  workspace_id text primary key,
  user_id uuid references auth.users(id) on delete set null,
  payload jsonb not null,
  updated_at timestamptz not null default now()
);
```

* **Chave de Identificação (`workspace_id`):**
  * Se o usuário estiver autenticado via **Supabase Auth** (`email`/`password`), usar `user_${user.id}`.
  * Caso contrário (modo rápido sem login), usar o ID configurado pelo usuário (padrão: `carteira-principal`).
* **Acesso Rápido Multi-Dispositivo (Magic Hash Link):**
  * O app suporta leitura de parâmetros via fragmento URL (`#sb_url=...&sb_key=...&ws=...&g_key=...`) para autoconfigurar Supabase e API Key no primeiro acesso sem digitação manual.

### 2.2. Estrutura do Objeto `payload` (JSON Schema)
Todo o estado da aplicação é serializado no campo `payload` (JSONB):

```json
{
  "version": 2,
  "savedAt": "2026-12-03T19:00:00.000Z",
  "geminiApiKey": "AIzaSy...",
  "calibration": {
    "wCred": 35,
    "wSent": 35,
    "wMacro": 30,
    "riskProfile": "Moderado"
  },
  "autoCollect": {
    "topic": "Mercado Financeiro Brasil, B3, Google Finanças e Ibovespa",
    "intervalMinutes": 15,
    "lastCollectedAt": "2026-12-03T18:45:00.000Z"
  },
  "macroIndicators": [
    { "symbol": "IBOV", "label": "IBOVESPA", "value": "129.850", "changePct": 0.64, "source": "B3 / Brapi" }
  ],
  "marketAssets": [
    {
      "ticker": "PETR4",
      "gfSymbol": "PETR4:BVMF",
      "name": "Petrobras PN",
      "assetClass": "Ação B3",
      "sector": "Petróleo & Energia",
      "currency": "R$",
      "price": 37.90,
      "changeDay": 1.15,
      "change30d": 4.8,
      "change12m": 16.4,
      "dy": 14.2,
      "plOrPvpLabel": "P/L",
      "plOrPvp": 5.4,
      "min52w": 32.10,
      "max52w": 42.80,
      "volatility": 29,
      "rsi": 54,
      "beta": 1.18,
      "liquidity": "R$ 1,4B/dia",
      "riskLevel": "Moderado",
      "bias": "Compra",
      "score": 84,
      "support": 35.82,
      "resistance": 40.74,
      "summary": "Resumo técnico...",
      "recentNews": ["Manchete 1", "Manchete 2"],
      "history252": [34.1, 34.5, 37.9]
    }
  ],
  "analyses": [
    {
      "id": "anl-123",
      "createdAt": "2026-12-03T15:00:00.000Z",
      "source": "Valor Econômico / B3",
      "credibilityKey": "tier1",
      "url": "https://...",
      "title": "Título da notícia",
      "content": "Texto completo",
      "engine": "Gemini IA",
      "influenceScore": 84,
      "sentimentScore": 68,
      "macroImpactScore": 80,
      "impactDurationLabel": "5 a 7 dias úteis",
      "impactDecayCurve": [94, 86, 74, 60, 46, 32, 18],
      "summary": "Resumo executivo",
      "recommendations": [
        {
          "asset": "PETR4",
          "sector": "Petróleo & Energia",
          "horizon": "Diário",
          "action": "COMPRAR / ENTRAR",
          "riskLevel": "Moderado",
          "baseLossProbability": 28,
          "lossProbability": 26,
          "gainProbability": 74,
          "scenarios": { "optimistic": 41, "base": 33, "pessimistic": 26 },
          "rationale": "Justificativa...",
          "schedule": {
            "buyStartDate": "2026-12-03",
            "buyEndDate": "2026-12-05",
            "sellTargetDate": "2026-12-08",
            "sellLimitDate": "2026-12-10"
          },
          "userTrade": {
            "buyDate": "2026-12-03",
            "buyPrice": 37.90,
            "investedAmount": 2000,
            "sellDate": "",
            "sellPrice": null,
            "notes": "Entrada na zona verde"
          },
          "feedback": {
            "status": "Pendente",
            "actualReturn": null,
            "notes": ""
          }
        }
      ]
    }
  ],
  "feedItems": []
}
```

---

## 3. Regras de Negócio & Fórmulas Matemáticas (Core Engine)

Qualquer implementação Android deve replicar exatamente estas 4 regras:

### 3.1. Credibilidade das Fontes (`CREDIBILITY_MAP`)
* `official` (Oficial / Regulador: BCB, Copom, CVM, Fed, Tesouro): **95 pontos**
* `tier1` (Mídia Financeira Tier-1: Valor, InfoMoney, Reuters, Bloomberg, Estadão, Folha): **85 pontos**
* `general` (Portal Geral): **65 pontos**
* `rumor` (Rumor / Especulação): **35 pontos**

### 3.2. Índice de Influência da Notícia (IIN) & Probabilidade de Perda (PAP)
Dados os pesos calibráveis ($W_{cred}, W_{sent}, W_{macro}$) e o fator de perfil de risco ($F_{perfil} \in \{1.15 \text{ Conservador}, 1.00 \text{ Moderado}, 0.88 \text{ Agressivo}\}$):

$$IIN = \frac{W_{cred} \cdot Cred + W_{sent} \cdot |Sent| + W_{macro} \cdot Macro}{W_{cred} + W_{sent} + W_{macro}}$$

$$PAP = \text{Clamp}\left(\text{ProbBase} \cdot F_{perfil} \cdot \left(1.35 - \frac{IIN}{200}\right),\ 5\%,\ 92\%\right)$$

$$\text{ProbGanho} = 100 - PAP$$

### 3.3. Calendário Dinâmico de Risco Progressivo
Cada recomendação possui 4 marcos de data (`buyStartDate`, `buyEndDate`, `sellTargetDate`, `sellLimitDate`):
* **Padrões por Horizonte (a partir de `D0`):**
  * **Diário:** Compra `D0` a `D+2` | Venda Alvo `D+5` | Limite Saída `D+7`
  * **Semanal:** Compra `D0` a `D+4` | Venda Alvo `D+10` | Limite Saída `D+14`
  * **Mensal:** Compra `D0` a `D+7` | Venda Alvo `D+22` | Limite Saída `D+32`
* **Regras de Coloração Dia a Dia:**
  1. `dia < buyStartDate`: **Pré-Entrada** (Cinza escuro, risco timing `+5%`).
  2. `buyStartDate <= dia <= buyEndDate`: **Zona Verde Ideal** (Verde Esmeralda `#10b981`, risco adicional `0%`). `buyStartDate` = "Dia 1"; `buyEndDate` = "Fim Ent.".
  3. `buyEndDate < dia < sellTargetDate`: **Degradação Progressiva de Risco** conforme razão $r = \frac{\text{dia} - \text{buyEndDate}}{\text{sellTargetDate} - \text{buyEndDate}}$:
     * $r \le 0.34$: **Risco Leve** (Verde-Limão `#a3e635`, `+6%` a `+12%`).
     * $0.34 < r \le 0.68$: **Risco Crescente** (Âmbar `#f59e0b`, `+13%` a `+18%`).
     * $r > 0.68$: **Alto Risco de Entrada** (Laranja `#f97316`, `+19%` a `+24%`).
  4. `sellTargetDate <= dia <= sellLimitDate`: **Janela de Venda / Saque** (Rosa/Vermelho `#f43f5e`).
  5. `dia > sellLimitDate`: **Ciclo Expirado** (Vermelho escuro `#991b1b`).
  6. **Dia Atual (`HOJE`):** Destaque com borda/anel Ciano (`#22d3ee`).
  7. **Operação do Usuário:** Marcações `COMPREI` (Violeta `#8b5cf6`) e `VENDI` (Azul `#38bdf8`).

### 3.4. Projeção Futura Probabilística (Cone de Preços)
Para um ativo com preço atual $P_0$, volatilidade anualizada $\sigma$, score $S$ e variação 30d $M_{30d}$, projetado para $H$ dias ($t = H / 252$):
* $\mu_{anual} = 0.55 \cdot \frac{S - 62}{100} + 0.45 \cdot \text{Clamp}\left(\frac{M_{30d}}{100} \cdot 1.4,\ -0.25,\ 0.30\right)$
* **Cenário Base:** $P_{base}(t) = P_0 \cdot (1 + \mu_{anual} \cdot t)$
* **Cenário Otimista:** $P_{otimista}(t) = P_0 \cdot (1 + \mu_{anual} \cdot t + 1.15 \cdot \sigma \cdot \sqrt{t})$
* **Cenário Pessimista:** $P_{pessimista}(t) = \max\left(0.1,\ P_0 \cdot (1 + \mu_{anual} \cdot t - 1.15 \cdot \sigma \cdot \sqrt{t})\right)$

---

## 4. Fontes de Dados & APIs Externas Utilizadas

No **Android**, as requisições HTTP nativas (`OkHttp` / `CapacitorHttp`) **não sofrem bloqueio de CORS**, permitindo consultar os endpoints diretamente sem proxies:

1. **Cotações B3 & Histórico (Candles):**
   * `GET https://brapi.dev/api/quote/{TICKER}?range=3mo&interval=1d`
   * Retorna `regularMarketPrice`, `regularMarketChangePercent`, `fiftyTwoWeekLow`, `fiftyTwoWeekHigh`, `priceEarnings` e `historicalDataPrice` (usado para calcular **RSI(14)** e **Volatilidade Anualizada** reais).
2. **Câmbio & Criptomoedas:**
   * `GET https://economia.awesomeapi.com.br/json/last/USD-BRL`
   * `GET https://economia.awesomeapi.com.br/json/last/BTC-USD` e `BTC-BRL`
3. **Taxa Selic Meta Oficial (Banco Central do Brasil):**
   * `GET https://api.bcb.gov.br/dados/serie/bcdata.sgs.432/dados/ultimos/1?formato=json`
4. **Feeds RSS de Notícias Financeiras (Direto no Android sem Proxy):**
   * Google Notícias Finanças BR: `https://news.google.com/rss/search?q={QUERY}&hl=pt-BR&gl=BR&ceid=BR:pt-419`
   * InfoMoney: `https://www.infomoney.com.br/feed/`
5. **Análise Qualitativa & Grounding (Google Gemini API):**
   * `POST https://generativelanguage.googleapis.com/v1beta/models/gemini-3-flash-preview:generateContent?key={API_KEY}`
   * Com fallback local determinístico caso o usuário esteja offline ou sem chave/cota (`HTTP 429`).

---

## 5. Estrutura de Telas & Módulos do Aplicativo

1. **Barra Superior & Ticker Macro:** Status de sincronização (Local / Supabase), Sino de Alertas Inteligentes (janelas verdes abertas, posições no alvo de venda, eventos macro em ≤ 3 dias), Configurador Supabase/Auth e Configurador API Key Gemini.
2. **Aba 1 — Dashboard & Calendário:** 4 KPIs, filtro por horizonte (`Todos`, `Diário`, `Semanal`, `Mensal`), grade mensal interativa com cores de risco por dia, modal de registro de compra/venda (`COMPREI`/`VENDI`) com comparativo de timing, cards de ativos e gráficos de decaimento de impacto + cenários probabilísticos.
3. **Aba 2 — Carteira & Gestão de Risco:** Consolidado de capital alocado, lucro/prejuízo marcado a mercado (P&L), gráfico de alocação por classe de ativo, alerta de concentração e **Calculadora de Position Sizing & Stop Loss** (`Risco Máximo = Banca × %Risco`, `Qtd Ideal = Risco Máximo / |Entrada - Stop|`).
4. **Aba 3 — Mercado & Google Finanças:** Busca ao vivo por ticker, filtros por classe/setor/risco/DY mínimo, indicadores técnicos (DY, P/L ou P/VP, Mín/Máx 52s, Volatilidade, RSI 14, Suporte/Resistência, Beta), gráfico histórico + cone de projeção (`+15D`, `+30D`, `+90D`) e agenda de eventos macro.
5. **Aba 4 — Notícias & Coleta Auto:** Coletor automático por foco temático, extrator de metadados por URL, importador manual/JSON e feed classificado por credibilidade.
6. **Aba 5 — Métricas & Calibração:** Sliders de pesos ($W_{cred}, W_{sent}, W_{macro}$), seletor de perfil de risco e simulador instantâneo.
7. **Aba 6 — Histórico, Compras & Feedback:** Comparativo de retorno médio (Compras na Zona Verde vs. Pós-Verde), taxa de acerto por horizonte e por fonte, auditoria de resultado real (`Acertou`, `Parcial`, `Errou`) e exportação CSV/JSON.

---

## 6. Prompt Pronto para Colar no Google AI Studio (Geração da Versão Android)

Copie o bloco abaixo e cole diretamente no **Google AI Studio** junto com os arquivos `pulsequant.html`, `package.json`, `capacitor.config.json` e `supabase_setup.sql`:

```text
Atue como um Engenheiro Sênior Mobile Android (Kotlin/Jetpack Compose e Capacitor).
Com base na documentação técnica do projeto PulseQuant fornecida:

1. Gere a estrutura completa do aplicativo Android pronto para compilação no Android Studio, utilizando:
   - Opção A (Híbrida Nativa Rápida): Projeto Capacitor 6 com `CapacitorHttp` ativado para eliminar bloqueios de CORS, SplashScreen dark (#090d16), StatusBar integrada, armazenamento seguro de chaves (Preferences/Keystore), notificações locais (`@capacitor/local-notifications`) para alertar quando um ativo entrar na Zona Verde ou atingir o Alvo de Venda, e suporte a Deep Links (`pulsequant://auth` ou `#sb_url=...`) para login automático.
   - Ou Opção B (100% Nativo Kotlin + Jetpack Compose + Retrofit/OkHttp + Supabase-kt + Vico Charts), caso eu solicite reescrita nativa.

2. Requisitos obrigatórios para o Android:
   - Como o Android executa requisições HTTP nativamente (OkHttp), conecte o coletor de notícias diretamente aos feeds XML do Google Notícias Finanças BR (`https://news.google.com/rss/search?...`) e InfoMoney (`https://www.infomoney.com.br/feed/`) sem depender de proxies CORS de terceiros.
   - Mantenha 100% de compatibilidade com a tabela `public.pulsequant_workspaces` no Supabase (`workspace_id`, `user_id`, `payload`, `updated_at`) e com as APIs Brapi (B3), AwesomeAPI (USD/BRL e BTC) e Banco Central do Brasil (Selic série 432).
   - Garanta interface 100% responsiva para telas mobile (touch targets >= 44dp, navegação inferior/tabs fluidas e modais adaptados ao teclado virtual do Android).

Comece me entregando os arquivos configurados do projeto Android (incluindo AndroidManifest.xml com permissões de Internet e Notificações, MainActivity, e os ajustes de código para requisições nativas e notificações locais).
```