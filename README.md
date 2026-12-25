# Inflection Research website

Static site for [inflection-research.com](https://inflection-research.com), served by GitHub Pages.

## Structure

| Path | What it is |
|---|---|
| `index.html` | Front door: subscribe and sign in. `?next=portfolio` opens that page after sign-in |
| `home/` | Home page, open to everyone: who we are and what we do |
| `login/` | Forwards to the front door |
| `assets/js/access.js` | List of valid codes (as hashes) and the check used by members-only pages |
| `research/` | Research library (report cards) |
| `portfolio/` | Members-only portfolio page, rendered from `data/portfolio.json` |
| `about/`, `contact/` | About and contact pages |
| `assets/css/` | `site.css` (shared) and `portfolio.css` |
| `assets/js/` | `site.js` (menu, copy button) and `portfolio.js` (portfolio charts and tables) |
| `assets/img/` | Logo marks, social preview image, touch icon |
| `data/portfolio.json` | Portfolio data, written by `scripts/ibkr_sync.py` (sample data until the first IBKR sync). |
| `data/trade-notes.json` | Optional notes shown under trades, keyed `YYYY-MM-DD:TICKER`. |
| `scripts/ibkr_sync.py` | Pulls the IBKR Activity Flex Query (one account only) and writes percentages-only portfolio data. |
| `scripts/market.py` | Index history, beta, forward P/E, market cap and sector lookup (Yahoo Finance). |
| `scripts/sync_config.json` | Indexes to compare with, optional sector/name overrides and symbols to leave out. |
| `data/security-info.json` | Automatic cache of each ticker's sector and underlying US stock. New trades are added by the sync. |
| `.github/workflows/sync-and-deploy.yml` | Runs the sync each weekday morning and deploys the site (Pages source: GitHub Actions). |
| `CNAME` | Custom domain for GitHub Pages |

## IBKR sync

Secrets (Settings › Secrets and variables › Actions): `IBKR_FLEX_TOKEN`, `IBKR_FLEX_QUERY_ID`, optional `IBKR_ACCOUNT_ID`.
The Flex Query must cover only the RRSP account (XML, Last 365 Calendar Days, Breakout by Day = Yes) with the
Change in NAV, Open Positions (Summary) and Trades (Execution) sections.
The public file never includes the account number, share counts, cash balances or dollar values.

## Portfolio data format

`data/portfolio.json` (version 2) holds `asOf`, `inception`, `cashWeight`, `beta`,
`returns` (`ytd`, `since` and one entry per completed calendar year, for the portfolio and each index),
`holdings[]`, `trades[]` and `history` (daily levels for the two charts, over the portfolio's own dates).
`avgPriceUsd` estimates the US-listed price behind each CDR purchase; `peg` is forward P/E over next fiscal year's expected earnings growth.
Weights are shifted slightly on purpose, and average prices leave out commission, so account size can't be worked out.

Nothing on this site is investment advice.
