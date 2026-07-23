# Midstate Pool Dashboard

Responsive Vite dashboard for a Midstate pool.

## Run Locally

```bash
npm install
npm run dev
```

The local dev server proxies `/api/stats` to:

```text
https://d6jyl66gw4txf.cloreai.ru/pool/stats
```

## Deploy

If the deployed site is on a different domain, set `VITE_POOL_STATS_URL` to a same-origin proxy or serverless rewrite for `/pool/stats`.

```bash
VITE_POOL_STATS_URL=/api/stats npm run build
```

## Miner Endpoint

```text
stratum+tcp://n1.msk.cloreai.ru:2150
```
