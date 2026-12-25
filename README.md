# Inflection Research website

Static site for [inflection-research.com](https://inflection-research.com), served by GitHub Pages.

## Structure

| Path | What it is |
|---|---|
| `index.html` | Home page |
| `research/` | Research library (report cards) |
| `portfolio/` | Public portfolio page, rendered from `data/portfolio.json` |
| `about/`, `contact/` | About and contact pages |
| `assets/css/` | `site.css` (shared) and `portfolio.css` |
| `assets/js/` | `site.js` (menu, copy button) and `portfolio.js` (portfolio charts and tables) |
| `assets/img/` | Logo marks, social preview image, touch icon |
| `data/portfolio.json` | Portfolio data, written by `scripts/ibkr_sync.py` (sample data until the first IBKR sync). |
| `data/trade-notes.json` | Optional notes shown under trades, keyed `YYYY-MM-DD:TICKER`. |
| `scripts/ibkr_sync.py` | Pulls the IBKR Activity Flex Query (one account only) and writes percentages-only portfolio data. |
| `scripts/sync_config.json` | Benchmark, sector labels, display names and symbols to leave out. |
| `.github/workflows/sync-and-deploy.yml` | Runs the sync each weekday morning and deploys the site (Pages source: GitHub Actions). |
| `CNAME` | Custom domain for GitHub Pages |

## IBKR sync

Secrets (Settings › Secrets and variables › Actions): `IBKR_FLEX_TOKEN`, `IBKR_FLEX_QUERY_ID`, optional `IBKR_ACCOUNT_ID`.
The Flex Query must cover only the RRSP account (XML, Last 365 Calendar Days, Breakout by Day = Yes) with the
Change in NAV, Open Positions (Summary) and Trades (Execution) sections.
The public file never includes the account number, share counts, cash balances or dollar values.

## Portfolio data format

`data/portfolio.json` holds `syncedAt`, `inception`, `cash`, `showDollarAmounts` (keep `false` on the public site),
`holdings[]` (`ticker`, `name`, `sector`, `shares`, `avgCost`, `price`, `dayChangePct`, `isNew`),
`trades[]` (`date`, `action`, `ticker`, `quantity`, `price`, `weightBefore`, `weightAfter`, `realizedReturnPct`, `note`)
and `history` (`dates`, `portfolio`, `benchmark` index levels, `benchmarkName`).

Nothing on this site is investment advice.
