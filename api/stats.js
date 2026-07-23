const DEFAULT_POOL_STATS_URL = "https://api.hashlume.xyz/pool/stats";
const CACHE_MS = 20000;

let cache = {
  at: 0,
  data: null,
};

function baseAddress(address = "") {
  const normalized = String(address || "").toLowerCase();
  return normalized.length > 64 ? normalized.slice(0, 64) : normalized;
}

function shortAddress(address = "", head = 12, tail = 8) {
  const base = baseAddress(address);
  return base.length > head + tail + 3 ? `${base.slice(0, head)}...${base.slice(-tail)}` : base;
}

function secondsSinceLatestBlock(stats) {
  const latest = (stats.recent_blocks || [])[0];
  const raw = Number(latest?.timestamp || latest?.block_ts || 0);
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  const ms = raw > 10_000_000_000 ? raw : raw * 1000;
  return Math.max(2, (Date.now() - ms) / 1000);
}

function scoreHashrate(stats, score) {
  const elapsed = secondsSinceLatestBlock(stats);
  const hashesPerShare = Number(stats.hashes_per_share || stats.hashesPerShare || 0);
  const shares = Number(score || 0);
  if (elapsed <= 0 || hashesPerShare <= 0 || shares <= 0) return 0;
  return (shares * hashesPerShare) / elapsed;
}

function publicMiner(miner, stats) {
  const base = baseAddress(miner.address);
  return {
    ...miner,
    hashrate: Number(miner.hashrate || 0) || scoreHashrate(stats, miner.score),
    canonical_address: miner.address,
    base_address: base,
    display_address: base,
    truncated_address: shortAddress(base),
  };
}

function publicWorker(worker, stats) {
  const base = baseAddress(worker.address);
  return {
    ...worker,
    hashrate: Number(worker.hashrate || 0) || scoreHashrate(stats, worker.score),
    canonical_address: worker.address,
    base_address: base,
    display_address: base,
    truncated_address: shortAddress(base),
  };
}

function publicStats(stats) {
  const poolHashrate = Number(stats.pool_hashrate || 0) || scoreHashrate(stats, stats.total_score);
  return {
    ...stats,
    pool_hashrate: poolHashrate,
    miners: (stats.miners || []).map((miner) => publicMiner(miner, stats)),
    workers: (stats.workers || []).map((worker) => publicWorker(worker, stats)),
  };
}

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
        data: publicStats(await response.json()),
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
