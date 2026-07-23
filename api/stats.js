const DEFAULT_POOL_STATS_URL = "https://api.hashlume.xyz/pool/stats";
const CACHE_MS = 20000;

let cache = {
  at: 0,
  data: null,
};

export default async function handler(req, res) {
  try {
    const now = Date.now();
    if (!cache.data || now - cache.at >= CACHE_MS) {
      const upstream = process.env.POOL_STATS_URL || DEFAULT_POOL_STATS_URL;
      const response = await fetch(upstream, {
        headers: { accept: "application/json" },
        cache: "no-store",
      });

      if (!response.ok) {
        throw new Error(`Pool API returned HTTP ${response.status}`);
      }

      cache = {
        at: now,
        data: await response.json(),
      };
    }

    res.statusCode = 200;
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.setHeader("cache-control", "s-maxage=20, stale-while-revalidate=60");
    res.end(JSON.stringify(cache.data));
  } catch (error) {
    res.statusCode = 502;
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
  }
}
