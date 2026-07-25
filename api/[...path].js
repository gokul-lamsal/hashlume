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
  const upstream = process.env.POOL_STATS_URL || process.env.VITE_POOL_STATS_URL || DEFAULT_POOL_STATS_URL;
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

async function loadStats() {
  const now = Date.now();
  if (cache.data && now - cache.at < CACHE_MS) return cache.data;

  const latest = await fetchStats();
  cache = { at: Date.now(), data: latest };
  return latest;
}

function currentEffort(stats) {
  try {
    const score = BigInt(Math.max(0, Number(stats.total_score || 0)));
    const networkTarget = BigInt(`0x${stats.network_target || "0"}`);
    const shareTarget = BigInt(`0x${stats.share_target || "0"}`);
    if (shareTarget <= 0n || networkTarget <= 0n) return { percent: 0, expected_shares: 0 };
    const expectedShares = (shareTarget + networkTarget / 2n) / networkTarget;
    return {
      percent: Number((score * 10000n) / expectedShares) / 100,
      expected_shares: Number(expectedShares),
    };
  } catch {
    return { percent: 0, expected_shares: 0 };
  }
}

function uniquePaidMinerCount(block, poolAddress) {
  const addresses = new Set(
    (block.payouts || [])
      .map((payout) => String(payout.address || "").toLowerCase())
      .filter(Boolean),
  );
  addresses.delete(String(poolAddress || "").toLowerCase());
  return addresses.size;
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

function summarizeBlock(block, stats) {
  const effort = currentEffort(stats);
  const paid = (block.payouts || []).reduce((sum, payout) => sum + Number(payout.value || 0), 0);
  const blockScore = Number(block.total_score || block.score || 0);

  return {
    height: block.height,
    hash: block.hash,
    timestamp: block.timestamp,
    paid,
    miner_count: uniquePaidMinerCount(block, stats.pool_address),
    effort_percent: effort.expected_shares > 0 ? (blockScore / effort.expected_shares) * 100 : 0,
  };
}

function minerDetails(stats, address, rates) {
  const normalized = String(address || "").toLowerCase();
  const miner = (stats.miners || []).find((item) => String(item.address || "").toLowerCase() === normalized)
    || (stats.miners || []).find((item) => String(item.address || "").toLowerCase().startsWith(normalized));
  if (!miner) return null;
  const canonical = String(miner.address || "").toLowerCase();

  const workers = activeWorkers(stats.workers || []).filter((worker) => String(worker.address || "").toLowerCase() === canonical);
  const recent_payouts = (stats.recent_blocks || [])
    .map((block) => ({
      height: block.height,
      hash: block.hash,
      timestamp: block.timestamp,
      value: (block.payouts || [])
        .filter((payout) => String(payout.address || "").toLowerCase() === canonical)
        .reduce((sum, payout) => sum + Number(payout.value || 0), 0),
    }))
    .filter((payout) => payout.value > 0)
    .slice(0, 10);

  return {
    ...publicMiner(miner, rates),
    workers: workers.map((worker) => publicWorker(worker, rates)),
    recent_payouts,
    blocks_won: recent_payouts.length,
    total_earned: recent_payouts.reduce((sum, payout) => sum + Number(payout.value || 0), 0),
    active_miners: stats.worker_activity_supported ? activeMinerCount(activeWorkers(stats.workers || [])) : stats.active_miners,
    block_reward: stats.block_reward,
    block_time_secs: stats.block_time_secs,
    hashes_per_share: stats.hashes_per_share,
    network_hashrate: stats.network_hashrate,
    network_height: stats.network_height,
    network_target: stats.network_target,
    pool_address: stats.pool_address,
    pool_fee_percent: stats.pool_fee_percent,
    pool_hashrate: Number(stats.pool_hashrate || 0) || rates.pool,
    recent_blocks_count: (stats.recent_blocks || []).length,
    share_target: stats.share_target,
    total_blocks: stats.total_blocks,
    total_score: stats.total_score,
  };
}

function json(res, status, body) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("cache-control", "no-store");
  res.end(JSON.stringify(body));
}

export default async function handler(req, res) {
  try {
    const stats = await loadStats();
    const rates = calculateRates(stats, Date.now());
    const path = Array.isArray(req.query.path) ? req.query.path : [];
    const [resource, id] = path;

    if (!resource || resource === "stats") {
      return json(res, 200, publicStats(stats));
    }

    if (resource === "overview") {
      return json(res, 200, {
        network_height: stats.network_height,
        network_hashrate: stats.network_hashrate,
        pool_hashrate: Number(stats.pool_hashrate || 0) || rates.pool,
        active_miners: stats.worker_activity_supported ? activeMinerCount(activeWorkers(stats.workers || [])) : stats.active_miners,
        total_blocks: stats.total_blocks,
        total_score: stats.total_score,
        block_reward: stats.block_reward,
        pool_fee_percent: stats.pool_fee_percent,
        pool_address: stats.pool_address,
        share_target: stats.share_target,
        network_target: stats.network_target,
        effort: currentEffort(stats),
      });
    }

    if (resource === "miners") {
      return json(res, 200, {
        miners: (stats.miners || []).map((miner) => publicMiner(miner, rates)),
        active_miners: stats.worker_activity_supported ? activeMinerCount(activeWorkers(stats.workers || [])) : stats.active_miners,
        total_score: stats.total_score,
      });
    }

    if (resource === "miner" && id) {
      const miner = minerDetails(stats, id, rates);
      return miner ? json(res, 200, miner) : json(res, 404, { error: "Miner not found" });
    }

    if (resource === "blocks") {
      return json(res, 200, {
        blocks: (stats.recent_blocks || []).map((block) => summarizeBlock(block, stats)),
      });
    }

    if (resource === "payouts") {
      const payouts = [];
      for (const block of stats.recent_blocks || []) {
        for (const payout of block.payouts || []) {
          if (String(payout.address || "").toLowerCase() === String(stats.pool_address || "").toLowerCase()) continue;
          payouts.push({
            height: block.height,
            hash: block.hash,
            timestamp: block.timestamp,
            address: baseAddress(payout.address),
            canonical_address: payout.address,
            truncated_address: shortAddress(payout.address),
            value: Number(payout.value || 0),
          });
        }
      }
      return json(res, 200, { payouts: payouts.slice(0, 10) });
    }

    return json(res, 404, { error: "Unknown API route" });
  } catch (error) {
    return json(res, 502, { error: error instanceof Error ? error.message : String(error) });
  }
}
