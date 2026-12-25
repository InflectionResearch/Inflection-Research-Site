# Inflection Research website

Static site for [inflection-research.com](https://inflection-research.com), served by Cloudflare. Every push to `main` publishes it.

## Structure

| Path | What it is |
|---|---|
| `index.html` | Front door: subscribe and sign in. `?next=portfolio` opens that page after sign-in |
| `subscribe/` | Subscription page: monthly or yearly plan, then a password |
| `home/` | Home page, open to everyone: who we are and what we do |
| `login/` | Forwards to the front door |
| `assets/js/access.js` | Member accounts: sign-in, access check, private data |
| `admin/` | Members page (owner only): give or pause access |
| `supabase/functions/` | Server functions: sign-up, Stripe payments, and private storage for the daily sync |
| `scripts/private_store.py` | Moves the private portfolio data between Supabase and the sync |
| `research/` | Research library (report cards) |
| `portfolio/` | Members-only portfolio page, rendered from private data in Supabase |
| `about/`, `contact/` | About and contact pages |
| `assets/css/` | `site.css` (shared) and `portfolio.css` |
| `assets/js/` | `site.js` (menu, copy button) and `portfolio.js` (portfolio charts and tables) |
| `assets/img/` | Logo marks, social preview image, touch icon |
| `scripts/ibkr_sync.py` | Pulls the IBKR Activity Flex Query (one account only) and writes percentages-only portfolio data. |
| `scripts/market.py` | Index history, beta, forward P/E, market cap and sector lookup (Yahoo Finance). |
| `scripts/sync_config.json` | Indexes to compare with, optional sector/name overrides and symbols to leave out. |
| `.github/workflows/sync-and-deploy.yml` | Runs the sync each weekday morning. |
| `wrangler.jsonc`, `.assetsignore`, `_headers` | Cloudflare settings: how the site is served, files never published, security headers |

## IBKR sync

Secrets (Settings › Secrets and variables › Actions): `IBKR_FLEX_TOKEN`, `IBKR_FLEX_QUERY_ID`, optional `IBKR_ACCOUNT_ID`.
The Flex Query must cover only the RRSP account (XML, Last 365 Calendar Days, Breakout by Day = Yes) with the
Change in NAV, Open Positions (Summary) and Trades (Execution) sections.
The public file never includes the account number, share counts, cash balances or dollar values.

## Portfolio data format

The portfolio data is stored privately in Supabase, never in this repository. It (version 2) holds `asOf`, `inception`, `cashWeight`, `beta`,
`returns` (`ytd`, `since` and one entry per completed calendar year, for the portfolio and each index),
`holdings[]`, `trades[]` and `history` (daily levels for the two charts, over the portfolio's own dates).
`avgPriceUsd` estimates the US-listed price behind each CDR purchase; `peg` is forward P/E over next fiscal year's expected earnings growth.
Weights are shifted slightly on purpose, and average prices leave out commission, so account size can't be worked out.

Nothing on this site is investment advice.
