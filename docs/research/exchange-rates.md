# Where exchange rates for foreign-currency Accounts come from

Research for [#113](https://github.com/hectormosq/plenify/issues/113), a child of map #91. Sources were read and endpoints were probed on 2026-12-03.

**The need:** net worth is reported in EUR (see #96). A foreign-currency Account balance converts at **today's** rate. A foreign-currency Transaction converts at the rate for **its own date**. The source must:

- cover USD and some less common currencies, including Latin American ones;
- provide daily history going back years;
- be free, with terms that allow use in an app;
- be usable from the browser, or else need a server proxy;
- be cacheable in IndexedDB so the app works offline.

## TL;DR

- **Primary source: Frankfurter v2** (`api.frankfurter.dev/v2`). It needs no key, has no quotas, and sends `Access-Control-Allow-Origin: *`, so the browser can call it directly with no proxy. It covers 200+ currencies from 100+ central banks and official sources, including every Latin American currency tested. Daily history goes back to 1999 or earlier for most currencies. The code is MIT and it can be self-hosted with Docker. Commercial use is allowed.
- **Caveat:** Frankfurter's default rate is a **blend** across providers, and recent values can be revised. Store the rate on each Transaction once it is settled, instead of re-fetching it every time.
- **ECB only:** the ECB covers just 29 currencies and **no** Latin American currency except BRL and MXN. Its Data Portal API allows CORS; its well-known `eurofxref` XML files do **not**. That makes it a good cross-check or fallback for major currencies, but it cannot be the only source.
- **Do not depend on:**
  - *ExchangeRate-API open access*: no history, attribution required, no redistribution, and the endpoint may be retired.
  - *fawazahmed0 currency-api*: CC0 and CORS-enabled, but history starts only in March 2024 and its data sources are not documented.
- **Caching:** keep a TinyBase `exchangeRates` table keyed by date and currency. Fetch whole date ranges in one request, and treat a rate older than about 2 business days as fixed. Refresh "today" at most once a day. When offline, use the latest cached rate and show its date.

## 1. Frankfurter v2 (recommended)

**What it is:** an open-source API that collects rates from many official sources. v1 served ECB data only. v2 adds "219 currencies and 39 other assets" from "112 central banks and other official sources". [frankfurter.dev](https://frankfurter.dev/)

**Endpoints** [frankfurter.dev](https://frankfurter.dev/):

| Use | Endpoint |
|---|---|
| Latest rates | `/v2/rates?base=EUR&quotes=USD,…` |
| One date | add `&date=YYYY-MM-DD` |
| Time series | add `&from=…&to=…`, optionally `&group=week` or `&group=month` |
| One pair | `/v2/rate/EUR/USD?date=…` |
| Currency metadata | `/v2/currencies`, `/v2/currency/{code}` (includes start date, providers and any peg) |
| One provider only, no blending | `/v2/providers/ecb/rates`, or `providers=` on any query |
| Contributing provider rates | `expand=providers` |

There is no conversion endpoint: "Fetch the rate and multiply". CSV is available through a `.csv` suffix and NDJSON through the `Accept` header.

**v1 is deprecated:** v1 (`/v1/latest`) now sends a `deprecation` header and a `Link: </v2/rates>; rel="successor-version"` header (observed 2026-12-03). The docs say v1 "remains available indefinitely", but new code should use v2. [frankfurter.dev](https://frankfurter.dev/)

**Currency coverage:** each of these currencies was checked with `/v2/currency/{code}` on 2026-12-03. All are present and current to 2026-12-03:

| Currency | Daily data since | Providers |
|---|---|---|
| USD | 1948-06-21 | many |
| BRL | 1994-07-01 | many |
| MXN | 1991-11-12 | 37 |
| CLP | 1982-08-09 | 19 |
| COP | 1998-07-07 | 17 |
| PEN | 1998-07-07 | 18 |
| ARS | 1998-07-07 | 20 |
| UYU | 1998-07-07 | 15 |
| BOB | 1998-07-07 | 15 |
| PYG | 1999-01-04 | 11 |
| VES | 2018-05-29 | 12 |
| CRC | 1983-01-01 | 10 |
| GTQ, HNL, DOP | 1999-01-04 | 7–12 |
| NIO | 1999-01-04 | 9 (pegged to USD; the peg overrides the blend) |

Spot checks:

- `/v2/rate/EUR/COP?date=2005-03-15` returned a value.
- A range query `from=2026-11-25&to=2026-12-02` for COP and USD returned one row per day, weekends included.

**Blending methodology** [frankfurter.dev/methodology](https://frankfurter.dev/methodology/):

- Single-day spikes are screened out.
- Each provider contributes its latest observation within a 14-day lookback.
- When at least 4 providers quote a currency, a provider is dropped as an outlier if it is more than `max(10 × MAD, 5% of median)` from the median.
- The remaining providers are combined in a recency-weighted mean.
- Hard pegs override the blend.
- v2 blended series can include weekends, because some central banks publish on weekends.
- If a date has no new data, a single-date query returns "the latest blended rate within 14 days" and reports that observation's date.

**Revisions:** "Recent blended rates can shift slightly as new data arrives". Major currencies usually settle within 1–2 business days. Batch publishers can move a blend up to about a month later, and rebuilding a provider can change historical blends. Frankfurter's own advice for an immutable record is to store the rate, its date and the `expand=providers` output at transaction time, or to query a single official provider. [methodology](https://frankfurter.dev/methodology/)

**Limits and terms** [frankfurter.dev](https://frankfurter.dev/):

- "There are no quotas." Requests are rate-limited against abuse, but no figures are published.
- There is no SLA, though it is "fine for production use if you cache responses". "Caching … is encouraged."
- It is free for commercial use. Attribution is appreciated but optional.
- Data from provider endpoints "remain[s] subject to that provider's terms".

**Code and self-hosting:**

- The code is MIT-licensed.
- Self-host with `docker run -d --init -p 8080:8080 lineofflight/frankfurter`, plus a volume and `DATABASE_URL` pointing to a SQLite file for persistence.
- A few providers need free API keys when self-hosted.

[github.com/lineofflight/frankfurter](https://github.com/lineofflight/frankfurter)

**CORS (observed 2026-12-03):** `/v1` and `/v2` both respond with `access-control-allow-origin: *` and `access-control-allow-methods: GET, OPTIONS`. `/v2/rates` sends `cache-control: public, max-age=…, stale-if-error=86400`. **The browser can call it directly, so no proxy is required.**

## 2. ECB euro foreign exchange reference rates (the official source behind v1)

**Coverage and timing** [ECB reference rates](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html):

- 29 currencies against EUR, "usually updated at around 16:00 CET every working day".
- Not published on TARGET closing days.
- "Published for information purposes only", and their use for transactions is discouraged.
- The EUR/RUB rate has been suspended since 1 March 2022.

**Currency list** (`eurofxref-daily.xml`, 2026-12-02): USD, JPY, CZK, DKK, GBP, HUF, PLN, RON, SEK, CHF, ISK, NOK, TRY, AUD, BRL, CAD, CNY, HKD, IDR, ILS, INR, KRW, MXN, MYR, NZD, PHP, SGD, THB, ZAR.

**Latin American gap:** the only Latin American currencies are **BRL and MXN**. COP, CLP, PEN, UYU and the rest are missing. A Data Portal query for COP, CLP and ARS returned only an old ARS series, which ended 2020-10-30.

**History:** the daily USD series starts on 1999-01-04 (Data Portal `EXR/D.USD.EUR.SP00.A`). You can also download the files listed on the reference-rates page:

- `eurofxref-hist.zip` (CSV)
- `eurofxref-hist.xml` (full history)
- `eurofxref-hist-90d.xml` (last 90 days)

**Access methods:**

| Endpoint | CORS (2026-12-03) | Caching | Browser use |
|---|---|---|---|
| `www.ecb.europa.eu/stats/eurofxref/*.xml` | **No** `Access-Control-Allow-Origin` header | `cache-control: max-age=300` | Needs a server proxy |
| ECB Data Portal (`data-api.ecb.europa.eu/service/data/EXR/D.{CUR}.EUR.SP00.A?format=csvdata&startPeriod=…`) | `Access-Control-Allow-Origin: *` | `max-age=30` | Can be called directly |

**Terms:** you "may make free use of the information", and the ECB "must be cited as the source" when the information is reproduced. [ECB disclaimer & copyright](https://www.ecb.europa.eu/services/disclaimer/html/index.en.html)

**Role in Plenify:** a fallback or cross-check for the major currencies, available two ways:

- directly from the ECB Data Portal;
- through Frankfurter's no-blend endpoint, `/v2/providers/ecb/rates`. On 2026-12-02 it returned the same EUR/USD value, 1.0856, as `eurofxref`.

## 3. Other free sources (not recommended as primary)

| Source | Coverage | History | CORS | Terms / risks |
|---|---|---|---|---|
| **ExchangeRate-API "open access"** (`open.er-api.com/v6/latest/EUR`) | 160+ currencies, including Latin American ones | **None**: latest rate only, updated once a day. `/v6/history/...` returned 404. | `*` | Rate-limited with HTTP 429 and a 20-minute cool-off. Attribution link required. Data may be cached but "not redistribute[d]". `time_eol` warns the endpoint may be discontinued. [docs](https://www.exchangerate-api.com/docs/free) |
| **fawazahmed0 currency-api** (jsDelivr, with Cloudflare Pages fallback) | "200+ currencies", plus crypto and metals | Dated snapshots from **2024-03-02** only (2024-03-01 returns 404) | `*` | CC0, "No Rate limits". Upstream data sources are **not documented**, and the README asks clients to implement the fallback URL. [README](https://github.com/fawazahmed0/exchange-api) |

Neither source meets the "historical rate on the Transaction's date" requirement for older imports. Both could serve as an emergency source for "today".

## 4. Does the server need to proxy?

**No, not for Frankfurter or the ECB Data Portal.** Both allow any origin, so the client can fetch rates itself. That fits the local-first model: no backend change is needed, and the rates go straight into IndexedDB.

A thin server or Vercel endpoint would be worth adding only to:

1. read the ECB `eurofxref` files, which have no CORS header;
2. shield users from an upstream outage with an edge cache, using a long `s-maxage` for past dates;
3. move to a self-hosted Frankfurter later, if the public instance ever becomes unreliable.

None of these is needed for an MVP.

## 5. Suggested local caching for offline use

The current code knows only `DEFAULT_CURRENCY = 'EUR'` (`client/app/models/currencies.ts`). Transactions already store a `currency` column (`client/app/services/plenify.ts`). This is a suggested design:

- **Table:** add a TinyBase `exchangeRates` table (persisted in IndexedDB) with:
  - row id `${date}:${quote}`, with base always EUR;
  - cells `{ rate, observedDate, source: 'frankfurter-blend' | 'ecb' | …, fetchedAt, final: boolean }`;
  - `observedDate` holds the date Frankfurter reports, which may be earlier than the requested date on holidays.
- **Backfill:** for each foreign currency in use, fetch the whole span from its earliest Transaction to today in **one** range request (`/v2/rates?base=EUR&quotes=XXX&from=…&to=…`). After that, fetch only the missing tail. For a day with no row, use the latest row on or before that date, matching Frankfurter's own 14-day lookback.
- **Today:** fetch at most once per day, when online and when a foreign-currency Account exists. When offline, use the newest cached rate and show "rate as of <date>" next to the converted net worth.
- **Settled rates:** mark rows older than about 2 business days as `final` and stop re-fetching them. An optional low-frequency re-validation, for example monthly for the last 35 days, would pick up late revisions to blends.
- **Freeze the rate on each Transaction:**
  - When a Transaction's converted amount matters for reports, store `rateToEur` and `rateDate` on the Transaction once that rate is final.
  - This makes past reports reproducible even if Frankfurter later rebuilds a blend, and it follows Frankfurter's own guidance.
  - Account balances keep using the live rate for today.
- **Drive backup:** the rate cache is derived data. Leave it out of the Drive backup, or keep it there as an optional speed-up. The per-Transaction frozen rate *is* user data and belongs in the backup.
- **Credit:** show "Rates: Frankfurter (central bank sources)". It is optional for Frankfurter, but it is good practice, and the ECB asks for source citation if its data is reproduced.

## Open questions for the decision

- **Blend or ECB:** use the blended rate everywhere, or prefer the ECB-only provider for the ~29 currencies it covers and the blend only for the rest? The blend is simpler and gives one methodology. ECB-only is official and never revised, but it has gaps on TARGET holidays.
- **Frozen rates:** should the frozen per-Transaction rate be editable by the user, for example to enter the bank's actual conversion rate?
