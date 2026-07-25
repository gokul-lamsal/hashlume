const DEFAULT_SOLO_STATS_URL = "http://127.0.0.1:8082/pool/stats";
const CACHE_MS = 5000;
const UPSTREAM_TIMEOUT_MS = 4500;
const ACTIVE_WORKER_WINDOW_SECS = 5 * 60;

let cache = {
  at: 0,
  data: null,
};

async function fetchStats() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  const upstream = process.env.SOLO_POOL_STATS_URL || process.env.SOLO_STATS_URL || DEFAULT_SOLO_STATS_URL;

  try {
    const response = await fetch(upstream, {
      headers: { accept: "application/json" },
      cache: "no-store",
      signal: controller.signal,
    });

    if (!response.ok) throw new Error(`Solo pool API returned HTTP ${response.status}`);
    return response.json();
  } finally {
    clearTimeout(timeout);
  }
}

function baseAddress(address = "") {
  const normalized = String(address || "").toLowerCase();
  return normalized.length > 64 ? normalized.slice(0, 64) : normalized;
}

function shortAddress(address = "", head = 12, tail = 8) {
  const base = baseAddress(address);
  return base.length > head + tail + 3 ? `${base.slice(0, head)}...${base.slice(-tail)}` : base;
}

function publicMiner(miner) {
  const base = baseAddress(miner.address);
  return {
    ...miner,
    canonical_address: miner.address,
    base_address: base,
    display_address: base,
    truncated_address: shortAddress(base),
  };
}

function publicWorker(worker) {
  const base = baseAddress(worker.address);
  return {
    ...worker,
    canonical_address: worker.address,
    base_address: base,
    display_address: base,
    truncated_address: shortAddress(base),
  };
}

function activeWorkers(workers = [], nowSecs = Math.floor(Date.now() / 1000)) {
  const hasTimestamps = workers.some((worker) => Number(worker.last_share_at || 0) > 0);
  if (!hasTimestamps) return workers;
  const cutoff = nowSecs - ACTIVE_WORKER_WINDOW_SECS;
  return workers.filter((worker) => Number(worker.last_share_at || 0) >= cutoff);
}

function activeMinerCount(workers = []) {
  return new Set(workers.map((worker) => String(worker.address || "").toLowerCase()).filter(Boolean)).size;
}

function publicStats(stats) {
  const workers = activeWorkers(stats.workers || []);
  return {
    ...stats,
    mode: "solo",
    active_miners: stats.worker_activity_supported ? activeMinerCount(workers) : stats.active_miners,
    pool_hashrate: workers.length ? Number(stats.pool_hashrate || stats.hashrate || 0) : 0,
    miners: (stats.miners || []).map(publicMiner),
    workers: workers.map(publicWorker),
    recent_blocks: (stats.recent_blocks || []).map((block) => ({ ...block, mode: "solo" })),
  };
}

async function getPublicStats() {
  const now = Date.now();
  if (cache.data && now - cache.at < CACHE_MS) return cache.data;

  const latest = await fetchStats();
  cache = {
    at: Date.now(),
    data: publicStats(latest),
  };
  return cache.data;
}

export default async function handler(req, res) {
  try {
    res.statusCode = 200;
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.setHeader("cache-control", "no-store");
    res.end(JSON.stringify(await getPublicStats()));
  } catch (error) {
    res.statusCode = 502;
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
  }
}
