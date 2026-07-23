const DEFAULT_POOL_STATS_URL = "https://api.hashlume.xyz/pool/stats";
const CACHE_MS = 20000;

let cache = {
  at: 0,
  data: null,
};

async function loadStats() {
  const now = Date.now();
  if (cache.data && now - cache.at < CACHE_MS) return cache.data;

  const upstream = process.env.POOL_STATS_URL || process.env.VITE_POOL_STATS_URL || DEFAULT_POOL_STATS_URL;
  const response = await fetch(upstream, {
    headers: { accept: "application/json" },
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(`Pool API returned HTTP ${response.status}`);
  }

  const data = await response.json();
  cache = { at: now, data };
  return data;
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

function minerDetails(stats, address) {
  const normalized = String(address || "").toLowerCase();
  const miner = (stats.miners || []).find((item) => String(item.address || "").toLowerCase() === normalized)
    || (stats.miners || []).find((item) => String(item.address || "").toLowerCase().startsWith(normalized));
  if (!miner) return null;
  const canonical = String(miner.address || "").toLowerCase();

  const workers = (stats.workers || []).filter((worker) => String(worker.address || "").toLowerCase() === canonical);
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
    ...publicMiner(miner, stats),
    workers: workers.map((worker) => publicWorker(worker, stats)),
    recent_payouts,
    blocks_won: recent_payouts.length,
    total_earned: recent_payouts.reduce((sum, payout) => sum + Number(payout.value || 0), 0),
  };
}

function json(res, status, body) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("cache-control", "s-maxage=20, stale-while-revalidate=60");
  res.end(JSON.stringify(body));
}

export default async function handler(req, res) {
  try {
    const stats = await loadStats();
    const path = Array.isArray(req.query.path) ? req.query.path : [];
    const [resource, id] = path;

    if (!resource || resource === "stats") {
      return json(res, 200, publicStats(stats));
    }

    if (resource === "overview") {
      return json(res, 200, {
        network_height: stats.network_height,
        network_hashrate: stats.network_hashrate,
        pool_hashrate: Number(stats.pool_hashrate || 0) || scoreHashrate(stats, stats.total_score),
        active_miners: stats.active_miners,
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
        miners: (stats.miners || []).map((miner) => publicMiner(miner, stats)),
        active_miners: stats.active_miners,
        total_score: stats.total_score,
      });
    }

    if (resource === "miner" && id) {
      const miner = minerDetails(stats, id);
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
