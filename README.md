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
| `data/portfolio.json` | Portfolio data. Currently **sample data** (`"sample": true`); the planned IBKR Flex sync job will overwrite this file. |
| `CNAME` | Custom domain for GitHub Pages |

## Portfolio data format

`data/portfolio.json` holds `syncedAt`, `inception`, `cash`, `showDollarAmounts` (keep `false` on the public site),
`holdings[]` (`ticker`, `name`, `sector`, `shares`, `avgCost`, `price`, `dayChangePct`, `isNew`),
`trades[]` (`date`, `action`, `ticker`, `quantity`, `price`, `weightBefore`, `weightAfter`, `realizedReturnPct`, `note`)
and `history` (`dates`, `portfolio`, `benchmark` index levels, `benchmarkName`).

Nothing on this site is investment advice.
