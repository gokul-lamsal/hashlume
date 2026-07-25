const DEFAULT_POOL_STATS_URL = "https://api.hashlume.xyz/pool/stats";
const CACHE_MS = 5000;
const UPSTREAM_TIMEOUT_MS = 4500;
const ACTIVE_WORKER_WINDOW_SECS = 5 * 60;

let cache = {
  at: 0,
  data: null,
};

let previousSample = null;
let previousRates = {
  pool: 0,
  miners: new Map(),
  workers: new Map(),
};

async function fetchStats() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  const upstream = process.env.POOL_STATS_URL || DEFAULT_POOL_STATS_URL;
  try {
    const response = await fetch(upstream, {
      headers: { accept: "application/json" },
      cache: "no-store",
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`Pool API returned HTTP ${response.status}`);
    }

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

function scoreMap(items = [], keyForItem) {
  const map = new Map();
  for (const item of items) {
    map.set(keyForItem(item), Number(item.score || 0));
  }
  return map;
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

function calculateRates(stats, now) {
  const hashesPerShare = Number(stats.hashes_per_share || stats.hashesPerShare || 0);
  const current = {
    at: now,
    totalScore: Number(stats.total_score || 0),
    miners: scoreMap(stats.miners, (miner) => miner.address),
    workers: scoreMap(stats.workers, (worker) => `${worker.address}:${worker.worker}`),
  };

  if (!previousSample || hashesPerShare <= 0) {
    previousSample = current;
    return previousRates;
  }

  const elapsed = (now - previousSample.at) / 1000;
  if (elapsed <= 0) return previousRates;

  const rateFromDelta = (currentScore, previousScore, fallback = 0) => {
    const delta = Number(currentScore || 0) - Number(previousScore || 0);
    return delta > 0 ? (delta * hashesPerShare) / elapsed : fallback;
  };

  const miners = new Map();
  for (const [address, score] of current.miners) {
    miners.set(address, rateFromDelta(score, previousSample.miners.get(address), previousRates.miners.get(address) || 0));
  }

  const workers = new Map();
  for (const [workerKey, score] of current.workers) {
    workers.set(workerKey, rateFromDelta(score, previousSample.workers.get(workerKey), previousRates.workers.get(workerKey) || 0));
  }

  previousRates = {
    pool: rateFromDelta(current.totalScore, previousSample.totalScore, previousRates.pool),
    miners,
    workers,
  };
  previousSample = current;
  return previousRates;
}

function publicMiner(miner, rates) {
  const base = baseAddress(miner.address);
  return {
    ...miner,
    hashrate: Number(miner.hashrate || 0) || rates.miners.get(miner.address) || 0,
    canonical_address: miner.address,
    base_address: base,
    display_address: base,
    truncated_address: shortAddress(base),
  };
}

function publicWorker(worker, rates) {
  const base = baseAddress(worker.address);
  return {
    ...worker,
    hashrate: Number(worker.hashrate || 0) || rates.workers.get(`${worker.address}:${worker.worker}`) || 0,
    canonical_address: worker.address,
    base_address: base,
    display_address: base,
    truncated_address: shortAddress(base),
  };
}

function publicStats(stats) {
  const rates = calculateRates(stats, Date.now());
  const poolHashrate = Number(stats.pool_hashrate || 0) || rates.pool;
  const workers = activeWorkers(stats.workers || []);
  return {
    ...stats,
    active_miners: stats.worker_activity_supported ? activeMinerCount(workers) : stats.active_miners,
    pool_hashrate: poolHashrate,
    miners: (stats.miners || []).map((miner) => publicMiner(miner, rates)),
    workers: workers.map((worker) => publicWorker(worker, rates)),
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
