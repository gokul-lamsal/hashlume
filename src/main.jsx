import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Activity,
  BookmarkCheck,
  Blocks,
  CheckCircle2,
  Clock3,
  Copy,
  Download,
  Gauge,
  Gem,
  LayoutDashboard,
  Megaphone,
  Menu,
  Moon,
  Pickaxe,
  RefreshCcw,
  Search,
  Server,
  ShieldCheck,
  Timer,
  Star,
  Sun,
  Terminal,
  Trophy,
  Users,
  Wallet,
  X,
} from "lucide-react";
import "./styles.css";

const DEFAULT_STATS_URL = import.meta.env.VITE_POOL_STATS_URL || "/api/stats";
const SOLO_STATS_URL = import.meta.env.VITE_SOLO_STATS_URL || "/api/solo/stats";
const HASHDRAW_API_URL = import.meta.env.VITE_HASHDRAW_API_URL || "https://hashdraw-api.hashlume.xyz:30499/api/hashdraw";
const STRATUM_URL = import.meta.env.VITE_STRATUM_URL || "stratum+tcp://midstate.hashlume.xyz:3333";
const SOLO_STRATUM_URL = import.meta.env.VITE_SOLO_STRATUM_URL || "stratum+tcp://midstate.hashlume.xyz:4444";
const POOL_ADDRESS = import.meta.env.VITE_POOL_ADDRESS || "48ce3e47b564f7d572f4a2305e466e454c77ea16276e4405eb06acc0487dcff0";
const HASHDRAW_ADDRESS = import.meta.env.VITE_HASHDRAW_ADDRESS || "7d7c992eaa9894e20b4633a037d1a8e5ffcc734d58046b5837aa00d5c0ee02f01202385f";
const HASHRATE_WINDOW_MS = 60 * 1000;
const ACTIVE_WORKER_WINDOW_SECS = 5 * 60;
const TWO_256 = 1n << 256n;
const BOOKMARKED_MINERS_KEY = "hashlume-bookmarked-miners";
const HASHDRAW_ENTRY_KEY = "hashlume-hashdraw-entry";
const MINER_RELEASE_TAG = "v0.3.0-cmp.9";
const MINER_DOWNLOADS = [
  {
    id: "linux",
    label: "Linux",
    href: `https://github.com/hashlume/midstate-native-cuda-miner/releases/download/${MINER_RELEASE_TAG}/midstate-native-cuda-miner-linux-x86_64-cuda12.tar.gz`,
  },
  {
    id: "windows",
    label: "Windows",
    href: `https://github.com/hashlume/midstate-native-cuda-miner/releases/download/${MINER_RELEASE_TAG}/midstate-native-cuda-miner-windows-x86_64-cuda12.zip`,
  },
];
const MINER_OPTIONS = [
  {
    flag: "-o, --pool",
    value: "Pool :3333 / Solo :4444",
    description: "Selected Stratum endpoint. Pool pays by current block share weight; Solo pays the finder minus pool fee.",
  },
  {
    flag: "-a, --address",
    value: "Required",
    description: "Midstate payout address.",
  },
  {
    flag: "-w, --worker",
    value: "rig-1",
    description: "Name shown for this rig.",
  },
  {
    flag: "Auto tuning",
    value: MINER_RELEASE_TAG,
    description: "The current miner chooses GPU batch settings automatically and reads the pool share target.",
  },
  {
    flag: "--protocol-debug",
    value: "Optional",
    description: "Print detailed Stratum messages for connection and share troubleshooting.",
  },
];
const MINING_MODES = [
  {
    id: "pool",
    label: "Pool",
    endpoint: STRATUM_URL,
    title: "Score-Based PPLNS",
    description: "Each accepted block pays miners by their active share weight for that block.",
  },
  {
    id: "solo",
    label: "Solo",
    endpoint: SOLO_STRATUM_URL,
    title: "Solo Finder Payout",
    description: "The miner who finds the block receives the block reward minus pool fee.",
  },
];
const HASHDRAW_MDS_PER_GMDS = 1024 ** 3;
const HASHDRAW_ROUND = {
  id: 0,
  seedCommitment: "",
  futureBlockHeight: 0,
  participants: [],
};
const HASHDRAW_ROUND_HISTORY = [];

const navItems = [
  { id: "pool-overview", label: "Pool Overview", icon: LayoutDashboard },
  { id: "solo-overview", label: "Solo Overview", icon: Pickaxe },
  { id: "hashdraw", label: "Hashdraw", icon: Gem },
  { id: "blocks", label: "Blocks", icon: Blocks },
  { id: "connect", label: "Connect", icon: Terminal },
];

function shortHash(value = "", head = 10, tail = 8) {
  if (!value) return "n/a";
  if (value.length <= head + tail + 3) return value;
  return `${value.slice(0, head)}...${value.slice(-tail)}`;
}

function formatNumber(value, digits = 0) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "n/a";
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: digits }).format(n);
}

function formatHashrate(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return "0 H/s";
  const units = ["H/s", "kN/s", "MN/s", "GN/s", "TN/s"];
  let scaled = n;
  let unit = 0;
  while (scaled >= 1000 && unit < units.length - 1) {
    scaled /= 1000;
    unit += 1;
  }
  const digits = scaled >= 100 ? 0 : scaled >= 10 ? 1 : 2;
  return `${scaled.toFixed(digits)} ${units[unit]}`;
}

function formatLiveHashrate(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? formatHashrate(n) : "0 H/s";
}

function formatMds(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "n/a";
  const units = [
    { value: 1024 ** 3, label: "gMDS" },
    { value: 1024 ** 2, label: "mMDS" },
    { value: 1024, label: "kMDS" },
  ];
  const unit = units.find((candidate) => n >= candidate.value);
  if (!unit) return `${formatNumber(n)} MDS`;

  const scaled = n / unit.value;
  const digits = Number.isInteger(scaled) ? 0 : scaled >= 100 ? 0 : scaled >= 10 ? 1 : 3;
  return `${Number(scaled.toFixed(digits))} ${unit.label}`;
}

function formatGmds(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "n/a";
  const scaled = n / 1024 ** 3;
  const digits = Number.isInteger(scaled) ? 0 : scaled >= 100 ? 0 : scaled >= 10 ? 2 : 3;
  return `${Number(scaled.toFixed(digits))} gMDS`;
}

function formatGmdsDecimal(value, digits = 2) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "n/a";
  return `${formatNumber(n, digits)} gMDS`;
}

function formatDuration(ms) {
  const seconds = Math.max(0, Math.ceil(Number(ms || 0) / 1000));
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return minutes > 0 ? `${minutes}m ${rest}s` : `${rest}s`;
}

function formatAge(timestamp) {
  const raw = Number(timestamp);
  if (!Number.isFinite(raw)) return "n/a";
  const ms = raw > 10_000_000_000 ? raw : raw * 1000;
  const seconds = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
  return `${Math.floor(seconds / 86400)}d`;
}

function timestampMs(timestamp) {
  const raw = Number(timestamp);
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  return raw > 10_000_000_000 ? raw : raw * 1000;
}

function currentEffort(stats) {
  try {
    const score = BigInt(Math.max(0, Number(stats.total_score || 0)));
    const networkTarget = BigInt(`0x${stats.network_target || "0"}`);
    const shareTarget = BigInt(`0x${stats.share_target || "0"}`);
    if (shareTarget <= 0n || networkTarget <= 0n) return { percent: 0, expectedShares: 0 };
    const expectedShares = (shareTarget + networkTarget / 2n) / networkTarget;
    return {
      percent: Number((score * 10000n) / expectedShares) / 100,
      expectedShares: Number(expectedShares),
    };
  } catch {
    return { percent: 0, expectedShares: 0 };
  }
}

function expectedSharesForTarget(networkTargetHex, shareTargetHex) {
  try {
    const networkTarget = BigInt(`0x${networkTargetHex || "0"}`);
    const shareTarget = BigInt(`0x${shareTargetHex || "0"}`);
    if (shareTarget <= 0n || networkTarget <= 0n) return 0;
    return Number((shareTarget + networkTarget / 2n) / networkTarget);
  } catch {
    return 0;
  }
}

function poolHashrateFromStats(stats, sampledRate = 0) {
  if (stats.worker_activity_supported && activeWorkers(stats.workers || []).length === 0) return 0;

  const direct = Number(stats.pool_hashrate || stats.poolHashrate || stats.hashrate || 0);
  if (Number.isFinite(direct) && direct > 0) return direct;

  const sampled = Number(sampledRate || 0);
  if (Number.isFinite(sampled) && sampled > 0) return sampled;

  const score = Number(stats.total_score || 0);
  const hashesPerShare = Number(stats.hashes_per_share || stats.hashesPerShare || 0);
  const latestBlock = (stats.recent_blocks || [])[0];
  const latestTimestamp = Number(latestBlock?.timestamp || latestBlock?.block_ts || 0);
  const latestMs = latestTimestamp > 10_000_000_000 ? latestTimestamp : latestTimestamp * 1000;
  const elapsed = latestMs > 0 ? Math.max(1, (Date.now() - latestMs) / 1000) : 0;

  return score > 0 && hashesPerShare > 0 && elapsed > 0 ? (score * hashesPerShare) / elapsed : 0;
}

function poolDominance(poolHashrate, networkHashrate) {
  const pool = Number(poolHashrate || 0);
  const network = Number(networkHashrate || 0);
  if (!Number.isFinite(pool) || !Number.isFinite(network) || pool <= 0 || network <= 0) return null;
  return (pool / network) * 100;
}

function activeWorkers(workers = [], nowSecs = Math.floor(Date.now() / 1000)) {
  const hasTimestamps = workers.some((worker) => Number(worker.last_share_at || 0) > 0);
  if (!hasTimestamps) return workers;
  const cutoff = nowSecs - ACTIVE_WORKER_WINDOW_SECS;
  return workers.filter((worker) => Number(worker.last_share_at || 0) >= cutoff);
}

function activeMinerCount(stats) {
  const workers = activeWorkers(stats.workers || []);
  if (!workers.length) return 0;
  return new Set(workers.map((worker) => normalizeAddress(worker.address)).filter(Boolean)).size;
}

function minerRouteFromPath(pathname) {
  const modeMatch = pathname.match(/^\/miner\/(pool|solo)\/([a-f0-9]{64,72})\/?$/i);
  if (modeMatch) return { mode: modeMatch[1].toLowerCase(), address: modeMatch[2].toLowerCase() };

  const legacyMatch = pathname.match(/^\/miner\/([a-f0-9]{64,72})\/?$/i);
  return legacyMatch ? { mode: "", address: legacyMatch[1].toLowerCase() } : { mode: "", address: "" };
}

function viewFromPath(pathname) {
  const normalized = pathname.replace(/\/+$/, "") || "/";
  if (normalized === "/hashdraw") return "hashdraw";
  return "pool-overview";
}

function normalizeAddress(value = "") {
  return value.trim().toLowerCase();
}

function addressMatches(candidate = "", query = "") {
  const normalizedCandidate = normalizeAddress(candidate);
  const normalizedQuery = normalizeAddress(query);
  if (!normalizedQuery) return false;
  return normalizedCandidate === normalizedQuery || normalizedCandidate.startsWith(normalizedQuery);
}

function findMinerByAddress(miners = [], address = "") {
  const normalized = normalizeAddress(address);
  if (!/^[a-f0-9]{64,72}$/.test(normalized)) return null;
  return miners.find((miner) => normalizeAddress(miner.address) === normalized)
    || miners.find((miner) => addressMatches(miner.address, normalized))
    || null;
}

function tagMiner(miner, mode, stats, rates) {
  return {
    ...miner,
    mode,
    sourceStats: stats,
    sourceRates: rates,
  };
}

function combinedMiners(poolStats, soloStats, poolRates, soloRates) {
  return [
    ...(poolStats?.miners || []).map((miner) => tagMiner(miner, "pool", poolStats, poolRates)),
    ...(soloStats?.miners || []).map((miner) => tagMiner(miner, "solo", soloStats, soloRates)),
  ];
}

function findMinerAcrossModes(poolStats, poolRates, soloStats, soloRates, address) {
  const poolMiner = findMinerByAddress(poolStats?.miners || [], address);
  if (poolMiner) return { miner: tagMiner(poolMiner, "pool", poolStats, poolRates), stats: poolStats, rates: poolRates, mode: "pool" };

  const soloMiner = findMinerByAddress(soloStats?.miners || [], address);
  if (soloMiner) return { miner: tagMiner(soloMiner, "solo", soloStats, soloRates), stats: soloStats, rates: soloRates, mode: "solo" };

  return null;
}

function findMinerForMode(poolStats, poolRates, soloStats, soloRates, address, mode) {
  if (mode === "solo") {
    const miner = findMinerByAddress(soloStats?.miners || [], address);
    return miner ? { miner: tagMiner(miner, "solo", soloStats, soloRates), stats: soloStats, rates: soloRates, mode: "solo" } : null;
  }

  if (mode === "pool") {
    const miner = findMinerByAddress(poolStats?.miners || [], address);
    return miner ? { miner: tagMiner(miner, "pool", poolStats, poolRates), stats: poolStats, rates: poolRates, mode: "pool" } : null;
  }

  return findMinerAcrossModes(poolStats, poolRates, soloStats, soloRates, address);
}

function tagBlock(block, mode, stats) {
  return {
    ...block,
    mode,
    sourceStats: stats,
  };
}

function combinedBlocks(poolStats, soloStats) {
  return [
    ...(poolStats?.recent_blocks || []).map((block) => tagBlock(block, "pool", poolStats)),
    ...(soloStats?.recent_blocks || []).map((block) => tagBlock(block, "solo", soloStats)),
  ].sort((a, b) => Number(b.timestamp || b.block_ts || 0) - Number(a.timestamp || a.block_ts || 0));
}

function baseAddress(address = "") {
  const normalized = normalizeAddress(address);
  return normalized.length > 64 ? normalized.slice(0, 64) : normalized;
}

function displayMinerAddress(minerOrAddress = "") {
  if (typeof minerOrAddress === "string") return baseAddress(minerOrAddress);
  return baseAddress(minerOrAddress.display_address || minerOrAddress.base_address || minerOrAddress.address || "");
}

function blockBelongsToMiner(block, minerAddress) {
  const normalizedMiner = normalizeAddress(minerAddress);
  if (!normalizedMiner) return false;

  const blockMiner = normalizeAddress(block.miner || block.miner_address || block.address || "");
  if (blockMiner && addressMatches(blockMiner, normalizedMiner)) return true;

  return (block.payouts || []).some((payout) => addressMatches(payout.address || "", normalizedMiner) && Number(payout.value || 0) > 0);
}

function statsFromPayload(data) {
  if (!data?.address) return data;
  return {
    ...data,
    miners: [data],
    workers: data.workers || [],
    recent_blocks: data.recent_blocks || [],
  };
}

function useTheme() {
  const [theme, setTheme] = useState(() => localStorage.getItem("midstate-theme") || "dark");
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("midstate-theme", theme);
  }, [theme]);
  return [theme, setTheme];
}

function useBookmarkedMiners() {
  const [bookmarks, setBookmarks] = useState(() => {
    try {
      const parsed = JSON.parse(localStorage.getItem(BOOKMARKED_MINERS_KEY) || "[]");
      if (!Array.isArray(parsed)) return [];
      return parsed
        .map((item) => {
          if (typeof item === "string") return { address: item.toLowerCase(), mode: "pool" };
          return {
            address: String(item.address || "").toLowerCase(),
            mode: item.mode === "solo" ? "solo" : "pool",
          };
        })
        .filter((item) => /^[a-f0-9]{64,72}$/i.test(item.address));
    } catch {
      return [];
    }
  });

  useEffect(() => {
    localStorage.setItem(BOOKMARKED_MINERS_KEY, JSON.stringify(bookmarks));
  }, [bookmarks]);

  function toggleBookmark(address, mode = "pool") {
    const normalized = address?.trim().toLowerCase();
    if (!/^[a-f0-9]{64,72}$/.test(normalized)) return;
    const normalizedMode = mode === "solo" ? "solo" : "pool";
    setBookmarks((current) => (
      current.some((item) => item.address === normalized && item.mode === normalizedMode)
        ? current.filter((item) => item.address !== normalized || item.mode !== normalizedMode)
        : [{ address: normalized, mode: normalizedMode }, ...current]
    ));
  }

  return [bookmarks, toggleBookmark];
}

function usePoolStats(url) {
  const [stats, setStats] = useState(null);
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const snapshots = useRef([]);
  const [rates, setRates] = useState({ pool: 0, miners: new Map() });

  useEffect(() => {
    let cancelled = false;
    let timer = null;

    async function load() {
      try {
        setStatus((s) => (s === "ready" ? "refreshing" : "loading"));
        const response = await fetch(url, { cache: "no-store" });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = statsFromPayload(await response.json());
        if (cancelled) return;

        const now = Date.now();
        const nextRates = calculateRollingRates(data, now, snapshots.current);
        setRates(nextRates);
        setStats(data);
        setLastUpdated(now);
        setStatus("ready");
        setError("");
      } catch (err) {
        if (cancelled) return;
        setStatus("error");
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        timer = setTimeout(load, 5000);
      }
    }

    load();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [url, refreshTick]);

  return {
    stats,
    rates,
    status,
    error,
    lastUpdated,
    refresh: () => setRefreshTick((value) => value + 1),
  };
}

function calculateRollingRates(data, now, snapshots) {
  const total = BigInt(Math.max(0, Math.trunc(Number(data.total_score || 0))));
  const miners = {};
  for (const miner of data.miners || []) {
    miners[normalizeAddress(miner.address)] = BigInt(Math.max(0, Math.trunc(Number(miner.score || 0))));
  }

  const previous = snapshots[snapshots.length - 1];
  if (previous && total < previous.total) snapshots.length = 0;
  snapshots.push({ at: now, total, miners });
  while (snapshots.length && snapshots[0].at < now - HASHRATE_WINDOW_MS) snapshots.shift();

  if (snapshots.length < 2) return { pool: 0, miners: new Map() };
  const oldest = snapshots[0];
  const elapsed = (now - oldest.at) / 1000;
  const hashesPerShare = hashesPerShareFromStats(data);
  if (elapsed <= 0 || hashesPerShare <= 0) return { pool: 0, miners: new Map() };

  const poolDelta = total - oldest.total;
  const minerRates = new Map();
  for (const [address, score] of Object.entries(miners)) {
    const delta = score - (oldest.miners[address] || 0n);
    minerRates.set(address, delta > 0n ? Number(delta * hashesPerShare) / elapsed : 0);
  }

  return {
    pool: poolDelta > 0n ? Number(poolDelta * hashesPerShare) / elapsed : 0,
    miners: minerRates,
  };
}

function hashesPerShareFromStats(data) {
  const direct = data.hashes_per_share || data.hashesPerShare;
  if (direct) return BigInt(Math.max(0, Math.trunc(Number(direct))));

  try {
    const shareTarget = BigInt(`0x${data.share_target || "0"}`);
    return shareTarget > 0n ? TWO_256 / shareTarget : 0n;
  } catch {
    return 0n;
  }
}

function App() {
  const [theme, setTheme] = useTheme();
  const initialMinerRoute = minerRouteFromPath(window.location.pathname);
  const [minerRoute, setMinerRoute] = useState(() => initialMinerRoute.address);
  const [minerRouteMode, setMinerRouteMode] = useState(() => initialMinerRoute.mode);
  const [view, setView] = useState(() => (initialMinerRoute.address ? "miner" : viewFromPath(window.location.pathname)));
  const [query, setQuery] = useState("");
  const [searchError, setSearchError] = useState("");
  const [mobileNav, setMobileNav] = useState(false);
  const [lastMinerMatch, setLastMinerMatch] = useState(null);
  const [bookmarkedMiners, toggleBookmark] = useBookmarkedMiners();
  const poolStatsState = usePoolStats(DEFAULT_STATS_URL);
  const soloStatsState = usePoolStats(SOLO_STATS_URL);
  const overviewState = view === "solo-overview" ? soloStatsState : poolStatsState;
  const stats = overviewState.stats || poolStatsState.stats || soloStatsState.stats;
  const status = overviewState.status;
  const error = overviewState.error;
  const lastUpdated = overviewState.lastUpdated;
  const refresh = () => {
    poolStatsState.refresh();
    soloStatsState.refresh();
  };

  const filteredMiners = useMemo(() => {
    const miners = combinedMiners(poolStatsState.stats, soloStatsState.stats, poolStatsState.rates, soloStatsState.rates);
    const q = query.trim().toLowerCase();
    if (!q) return miners;
    return miners.filter((miner) => addressMatches(miner.address, q) || miner.address.toLowerCase().includes(q));
  }, [poolStatsState.stats, soloStatsState.stats, query]);

  const lastUpdatedLabel = lastUpdated ? new Date(lastUpdated).toLocaleTimeString() : "waiting";
  const stale = lastUpdated ? Date.now() - lastUpdated > 90000 : false;
  const routedMinerMatch = findMinerForMode(poolStatsState.stats, poolStatsState.rates, soloStatsState.stats, soloStatsState.rates, minerRoute, minerRouteMode);
  const cachedMinerMatch = lastMinerMatch
    && lastMinerMatch.route === minerRoute
    && lastMinerMatch.mode === (minerRouteMode || lastMinerMatch.mode)
    ? lastMinerMatch.match
    : null;
  const effectiveMinerMatch = routedMinerMatch || cachedMinerMatch;
  const routedMiner = effectiveMinerMatch?.miner || null;
  const minerStatsState = minerRouteMode === "solo" ? soloStatsState : poolStatsState;
  const showOverviewApiError = (view === "pool-overview" || view === "solo-overview") && error;
  const showMinerApiError = view === "miner" && !minerStatsState.stats && minerStatsState.error;

  useEffect(() => {
    if (!routedMiner || !minerRoute || minerRoute.length <= 64) return;
    const base = displayMinerAddress(routedMiner);
    const mode = effectiveMinerMatch?.mode || minerRouteMode || "pool";
    window.history.replaceState({}, "", `/miner/${mode}/${base}`);
    setMinerRoute(base);
    setMinerRouteMode(mode);
  }, [routedMiner, effectiveMinerMatch?.mode, minerRoute, minerRouteMode]);

  useEffect(() => {
    if (!routedMinerMatch || !minerRoute) return;
    setLastMinerMatch({
      route: displayMinerAddress(routedMinerMatch.miner),
      mode: routedMinerMatch.mode || minerRouteMode || "pool",
      match: routedMinerMatch,
    });
  }, [routedMinerMatch, minerRoute, minerRouteMode]);

  useEffect(() => {
    function syncRoute() {
      const route = minerRouteFromPath(window.location.pathname);
      setMinerRoute(route.address);
      setMinerRouteMode(route.mode);
      setView(route.address ? "miner" : viewFromPath(window.location.pathname));
    }
    window.addEventListener("popstate", syncRoute);
    return () => window.removeEventListener("popstate", syncRoute);
  }, []);

  function selectView(nextView) {
    const nextPath = nextView === "hashdraw" ? "/hashdraw" : "/";
    if (window.location.pathname !== nextPath) window.history.pushState({}, "", nextPath);
    setMinerRoute("");
    setMinerRouteMode("");
    setSearchError("");
    setView(nextView);
  }

  function openMiner(address, modeOverride = "") {
    const normalized = address.trim().toLowerCase();
    if (!/^[a-f0-9]{64,72}$/.test(normalized)) {
      setSearchError("Enter a valid Midstate miner address.");
      return;
    }
    const preferredMode = modeOverride === "solo" || modeOverride === "pool"
      ? modeOverride
      : view === "solo-overview" ? "solo" : "pool";
    const match = findMinerForMode(poolStatsState.stats, poolStatsState.rates, soloStatsState.stats, soloStatsState.rates, normalized, preferredMode);
    const displayAddress = displayMinerAddress(match?.miner || normalized);
    setSearchError("");
    window.history.pushState({}, "", `/miner/${preferredMode}/${displayAddress}`);
    setMinerRoute(displayAddress);
    setMinerRouteMode(preferredMode);
    setView("miner");
    setQuery("");
  }

  function handleSearchKeyDown(event) {
    if (event.key !== "Enter") return;
    event.preventDefault();
    openMiner(query);
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Brand stats={poolStatsState.stats || stats} status={status} />
        <nav className="nav-list">
          {navItems.map((item) => (
            <NavButton key={item.id} item={item} active={view === item.id} onClick={() => selectView(item.id)} />
          ))}
        </nav>
        <MyMiners bookmarks={bookmarkedMiners} activeAddress={minerRoute} activeMode={minerRouteMode} onOpen={openMiner} />
        <div className="sidebar-footer">
          <MiniStat label="Pool fee" value={`${formatNumber(stats?.pool_fee_percent ?? 0, 2)}%`} />
          <MiniStat label="Address" value={shortHash(stats?.pool_address || POOL_ADDRESS, 7, 6)} mono />
        </div>
      </aside>

      <div className="main-shell">
        <header className="topbar">
          <button className="icon-btn mobile-only" onClick={() => setMobileNav(true)} title="Open navigation">
            <Menu size={19} />
          </button>
          {(view === "pool-overview" || view === "solo-overview") ? (
            <div className="search-box">
              <Search size={17} />
              <input value={query} onChange={(event) => { setQuery(event.target.value); setSearchError(""); }} onKeyDown={handleSearchKeyDown} placeholder="Search miner address" />
            </div>
          ) : (
            <div className="topbar-spacer" />
          )}
          <div className="topbar-actions">
            <StatusPill status={status} stale={stale} />
            <span className="updated">Updated {lastUpdatedLabel}</span>
            <button className="icon-btn" onClick={refresh} title="Refresh stats">
              <RefreshCcw className={status === "refreshing" || status === "loading" ? "refresh-spin" : ""} size={18} />
            </button>
            <button className="icon-btn" onClick={() => setTheme(theme === "dark" ? "light" : "dark")} title="Toggle theme">
              {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
            </button>
          </div>
        </header>

        {mobileNav && (
          <div className="mobile-drawer">
            <div className="drawer-panel">
              <div className="drawer-head">
                <Brand stats={poolStatsState.stats || stats} status={status} compact />
                <button className="icon-btn" onClick={() => setMobileNav(false)} title="Close navigation">
                  <X size={19} />
                </button>
              </div>
              {navItems.map((item) => (
                <NavButton
                  key={item.id}
                  item={item}
                  active={view === item.id}
                  onClick={() => {
                    selectView(item.id);
                    setMobileNav(false);
                  }}
                />
              ))}
              <MyMiners
                bookmarks={bookmarkedMiners}
                activeAddress={minerRoute}
                activeMode={minerRouteMode}
                onOpen={(address, mode) => {
                  openMiner(address, mode);
                  setMobileNav(false);
                }}
              />
            </div>
          </div>
        )}

        <main className="content">
          {searchError && <Notice tone="danger" title="Search error" body={searchError} />}
          {showOverviewApiError && <Notice tone="danger" title="API error" body={`${error}. Local dev uses a Vite proxy; deployed apps may need a rewrite if CORS is blocked.`} />}
          {showMinerApiError && <Notice tone="danger" title={`${minerRouteMode === "solo" ? "Solo" : "Pool"} API error`} body={`${minerStatsState.error}. Could not load ${minerRouteMode === "solo" ? "solo" : "pool"} stats for this miner.`} />}
          {!stats && status !== "error" && view !== "hashdraw" && <Skeleton />}
          {poolStatsState.stats && view === "pool-overview" && <Overview title="Pool Overview" modeLabel="pool" stats={poolStatsState.stats} rates={poolStatsState.rates} />}
          {soloStatsState.stats && view === "solo-overview" && <Overview title="Solo Overview" modeLabel="solo" stats={soloStatsState.stats} rates={soloStatsState.rates} />}
          {view === "solo-overview" && !soloStatsState.stats && soloStatsState.status === "error" && <Notice tone="danger" title="Solo API error" body={`${soloStatsState.error}. Check VITE_SOLO_STATS_URL or /api/solo/stats proxy.`} />}
          {view === "hashdraw" && <Hashdraw />}
          {stats && view === "miners" && <Miners miners={filteredMiners} />}
          {stats && view === "miner" && (
            <MinerDetail
              miner={routedMiner}
              address={minerRoute}
              stats={effectiveMinerMatch?.stats || (minerRouteMode === "solo" ? soloStatsState.stats : poolStatsState.stats) || stats}
              rates={effectiveMinerMatch?.rates || (minerRouteMode === "solo" ? soloStatsState.rates : poolStatsState.rates)}
              modeLabel={effectiveMinerMatch?.mode || minerRouteMode || "pool"}
              bookmarked={bookmarkedMiners.some((item) => (
                item.address === displayMinerAddress(routedMiner || minerRoute || "")
                && item.mode === (effectiveMinerMatch?.mode || minerRouteMode || "pool")
              ))}
              onToggleBookmark={toggleBookmark}
              onBack={() => selectView(minerRouteMode === "solo" ? "solo-overview" : "pool-overview")}
            />
          )}
          {stats && view === "blocks" && <BlocksView blocks={combinedBlocks(poolStatsState.stats, soloStatsState.stats)} />}
          {stats && view === "connect" && <Connect stats={stats} />}
        </main>

        <nav className="bottom-nav">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button key={item.id} className={view === item.id ? "active" : ""} onClick={() => selectView(item.id)}>
                <Icon size={18} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
}

function Brand({ stats, status, compact = false }) {
  return (
    <div className={compact ? "brand compact" : "brand"}>
      <div className="brand-mark">
        <Pickaxe size={21} />
      </div>
      <div>
        <div className="brand-title">HASHLUME.XYZ</div>
        <div className="brand-subtitle">
          {status === "ready" ? `height ${formatNumber(stats?.network_height)}` : "connecting"}
        </div>
      </div>
    </div>
  );
}

function NavButton({ item, active, onClick }) {
  const Icon = item.icon;
  return (
    <button className={`nav-button ${active ? "active" : ""}`} onClick={onClick}>
      <Icon size={18} />
      <span>{item.label}</span>
    </button>
  );
}

function MyMiners({ bookmarks, activeAddress, activeMode, onOpen }) {
  const activeBase = displayMinerAddress(activeAddress);
  return (
    <section className="my-miners">
      <div className="my-miners-title">
        <BookmarkCheck size={15} />
        <span>My Miners</span>
      </div>
      {bookmarks.length ? (
        <div className="my-miners-list">
          {bookmarks.map((bookmark) => (
            <button
              className={`my-miner-button ${activeBase === displayMinerAddress(bookmark.address) && activeMode === bookmark.mode ? "active" : ""}`}
              onClick={() => onOpen(bookmark.address, bookmark.mode)}
              key={`${bookmark.mode}:${bookmark.address}`}
              title={`${displayMinerAddress(bookmark.address)} (${bookmark.mode})`}
            >
              <Star size={13} fill="currentColor" />
              <span>{shortHash(displayMinerAddress(bookmark.address), 8, 6)} ({bookmark.mode})</span>
            </button>
          ))}
        </div>
      ) : (
        <p className="my-miners-empty">Star a miner to pin it here.</p>
      )}
    </section>
  );
}

function StatusPill({ status, stale }) {
  const label = stale ? "stale" : status === "ready" || status === "refreshing" ? "live" : status;
  return (
    <span className={`status-pill ${label}`}>
      <span />
      {label}
    </span>
  );
}

function PoolAnnouncement() {
  return (
    <section className="pool-announcement" aria-label="Pool announcement">
      <div className="pool-announcement-icon">
        <Megaphone size={18} />
      </div>
      <div>
        <strong>Install the new miner</strong>
        <p>Older miner shares may be rejected often. Update to {MINER_RELEASE_TAG} before mining on the pool.</p>
      </div>
    </section>
  );
}

function Overview({ title = "Pool Overview", modeLabel = "pool", stats, rates }) {
  const effort = currentEffort(stats);
  const poolHashrate = poolHashrateFromStats(stats, rates.pool);
  const dominance = poolDominance(poolHashrate, stats.network_hashrate);
  const dominanceLabel = modeLabel === "solo" ? "solo dominance" : "pool dominance";
  const visibleWorkers = activeWorkers(stats.workers || []);
  const activeMiners = stats.worker_activity_supported ? activeMinerCount(stats) : Number(stats.active_miners || 0);
  return (
    <>
      <Panel title={title} icon={modeLabel === "solo" ? Pickaxe : LayoutDashboard}>
        <dl className="detail-list">
          <div><dt>Mode</dt><dd>{modeLabel}</dd></div>
          <div><dt>Stratum</dt><dd>{modeLabel === "solo" ? SOLO_STRATUM_URL : STRATUM_URL}</dd></div>
          <div><dt>Accepted blocks</dt><dd>{formatNumber(stats.total_blocks)}</dd></div>
        </dl>
      </Panel>
      {modeLabel === "pool" && <PoolAnnouncement />}
      <section className="metric-grid">
        <MetricCard
          icon={Gauge}
          label={modeLabel === "solo" ? "Solo Hashrate" : "Pool Hashrate"}
          value={formatLiveHashrate(poolHashrate)}
          hint={dominance !== null ? `${formatNumber(dominance, 2)}% ${dominanceLabel}` : `${formatNumber(stats.total_score)} shares staked`}
          tone="green"
        />
        <MetricCard icon={Activity} label="Network Hashrate" value={formatHashrate(stats.network_hashrate)} hint={`height ${formatNumber(stats.network_height)}`} />
        <MetricCard icon={Users} label="Active Miners" value={formatNumber(activeMiners)} hint={`${formatNumber(visibleWorkers.length)} workers visible`} tone="amber" />
        <MetricCard icon={Blocks} label="Total Pool Blocks" value={formatNumber(stats.total_blocks)} hint="all-time accepted pool blocks" tone="green" />
        <MetricCard icon={Wallet} label="Block Reward" value={formatMds(stats.block_reward)} hint={`${formatNumber(stats.block_reward)} MDS · ${formatNumber(stats.pool_fee_percent, 2)}% fee`} />
        <MetricCard icon={Blocks} label="Current Effort" value={`${formatNumber(effort.percent, effort.percent < 10 ? 2 : 1)}%`} hint={`${formatNumber(stats.total_score)} of ${formatNumber(effort.expectedShares)} shares`} tone="amber" />
      </section>

      <Panel title="Pool Identity" icon={Server} action={<CopyButton value={stats.pool_address || POOL_ADDRESS} />}>
        <dl className="detail-list">
          <div><dt>Pool address</dt><dd>{shortHash(stats.pool_address || POOL_ADDRESS, 14, 12)}</dd></div>
          <div><dt>Share target</dt><dd>{shortHash(stats.share_target, 12, 10)}</dd></div>
          <div><dt>Network target</dt><dd>{shortHash(stats.network_target, 12, 10)}</dd></div>
        </dl>
      </Panel>

      <Panel title="Recent Blocks" icon={Blocks}>
        <BlockList blocks={(stats.recent_blocks || []).slice(0, 5).map((block) => tagBlock(block, modeLabel, stats))} stats={stats} compact />
      </Panel>
    </>
  );
}

function Miners({ miners }) {
  return (
    <div className="stack">
      <Panel title="Miners" icon={Users}>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Address</th>
                <th>Live Hashrate</th>
                <th>Accepted</th>
                <th>Rejected</th>
                <th>Weight</th>
                <th>Efficiency</th>
              </tr>
            </thead>
            <tbody>
              {miners.map((miner) => {
                const stats = miner.sourceStats || {};
                const rates = miner.sourceRates || { miners: new Map() };
                const accepted = Number(miner.accepted || 0);
                const rejected = Number(miner.rejected || 0);
                const total = accepted + rejected;
                const efficiency = total ? (accepted / total) * 100 : 100;
                const weight = Number(stats.total_score) ? (Number(miner.score || 0) / Number(stats.total_score)) * 100 : 0;
                const visibleAddress = displayMinerAddress(miner);
                return (
                  <tr key={miner.address}>
                    <td>
                      <div className="miner-address-cell">
                        <span className="address-value">{shortHash(visibleAddress, 12, 8)}</span>
                        <span className={`mode-badge ${miner.mode || "pool"}`}>({miner.mode || "pool"})</span>
                      </div>
                    </td>
                    <td>{formatLiveHashrate(rates.miners.get(normalizeAddress(miner.address)))}</td>
                    <td>{formatNumber(accepted)}</td>
                    <td>{formatNumber(rejected)}</td>
                    <td>{formatNumber(weight, 2)}%</td>
                    <td>{formatNumber(efficiency, 1)}%</td>
                  </tr>
                );
              })}
              {!miners.length && <EmptyRow cols={6} text="No miners matched your search." />}
            </tbody>
          </table>
        </div>
      </Panel>

    </div>
  );
}

function MinerDetail({ miner, address, stats, rates, modeLabel = "pool", bookmarked, onToggleBookmark, onBack }) {
  const bookmarkAddress = displayMinerAddress(miner || address);
  const bookmarkAction = (
    <button
      className={`star-button ${bookmarked ? "active" : ""}`}
      onClick={() => onToggleBookmark(bookmarkAddress, modeLabel)}
      title={bookmarked ? "Remove from My Miners" : "Add to My Miners"}
      disabled={!bookmarkAddress}
    >
      <Star size={17} fill={bookmarked ? "currentColor" : "none"} />
    </button>
  );

  if (!miner) {
    return (
      <Panel title={`Miner Details (${modeLabel})`} icon={Users} action={<div className="panel-actions">{bookmarkAction}<button className="secondary-button" onClick={onBack}>Back</button></div>}>
        <div className="miner-detail-head">
          <code className="long-code">{displayMinerAddress(address) || "No miner address provided"}</code>
        </div>
        {modeLabel === "pool" && <PoolAnnouncement />}
        <Notice
          tone="danger"
          title="Miner not found"
          body={`No active ${modeLabel} miner was found for this address. It will appear here after it submits accepted shares to the ${modeLabel} endpoint.`}
        />
      </Panel>
    );
  }

  const accepted = Number(miner.accepted || 0);
  const rejected = Number(miner.rejected || 0);
  const total = accepted + rejected;
  const efficiency = total ? (accepted / total) * 100 : 100;
  const weight = Number(stats.total_score) ? (Number(miner.score || 0) / Number(stats.total_score)) * 100 : 0;
  const liveHashrate = Number(rates.miners.get(normalizeAddress(miner.address)) || 0);
  const recentBlocks = stats.recent_blocks || [];
  const recentPayouts = (miner.recent_payouts || recentBlocks
    .map((block) => ({
      height: block.height,
      timestamp: block.timestamp || block.block_ts,
      hash: block.hash,
      value: (block.payouts || [])
        .filter((item) => item.address?.toLowerCase() === miner.address.toLowerCase())
        .reduce((sum, item) => sum + Number(item.value || 0), 0),
    }))
    .filter((payout) => payout.value > 0))
    .slice(0, 10);
  const payoutSummary = {
    totalEarned: Number(miner.total_earned ?? recentPayouts.reduce((sum, payout) => sum + Number(payout.value || 0), 0)),
  };
  const lastHourCutoff = Date.now() - 60 * 60 * 1000;
  const blocksLastHour = recentBlocks.filter((block) => (
    timestampMs(block.timestamp || block.block_ts) >= lastHourCutoff
      && blockBelongsToMiner(block, miner.address)
  )).length;
  const recentBlocksCount = Number(miner.recent_blocks_count ?? recentBlocks.length);
  const workerBlockCount = (workerName) => recentBlocks.filter((block) => {
    const blockWorker = String(block.worker || "").toLowerCase();
    if (blockWorker !== String(workerName || "").toLowerCase()) return false;
    const blockMiner = String(block.miner || block.miner_address || block.address || "").toLowerCase();
    return !blockMiner || blockMiner === miner.address.toLowerCase();
  }).length;
  const workers = activeWorkers(stats.workers || [])
    .filter((worker) => worker.address.toLowerCase() === miner.address.toLowerCase())
    .map((worker) => ({
      ...worker,
      blocks_found: Number(worker.blocks_found ?? workerBlockCount(worker.worker)),
    }))
    .sort((a, b) => Number(b.score || 0) - Number(a.score || 0));

  return (
    <div className="stack">
      <Panel title={`Miner Details (${modeLabel})`} icon={Users} action={<div className="panel-actions">{bookmarkAction}<button className="secondary-button" onClick={onBack}>Back</button></div>}>
        <code className="long-code">{displayMinerAddress(miner)}</code>
      </Panel>
      {modeLabel === "pool" && <PoolAnnouncement />}
      <section className="metric-grid">
        <MetricCard icon={Gauge} label="Live Hashrate" value={formatLiveHashrate(liveHashrate)} hint="60s rolling share estimate" tone="green" />
        <MetricCard
          icon={CheckCircle2}
          label={modeLabel === "pool" ? "1h PPLNS Shares" : "Solo Shares"}
          value={formatNumber(miner.score)}
          hint={modeLabel === "pool" ? `${formatNumber(weight, 2)}% of next pool block` : `${formatNumber(weight, 2)}% of solo activity`}
        />
        <MetricCard icon={Blocks} label="Blocks Last Hour" value={formatNumber(blocksLastHour)} hint="found in the last 60 minutes" />
        <MetricCard icon={Wallet} label="Total Earned" value={formatGmds(payoutSummary.totalEarned)} hint={`across last ${formatNumber(recentBlocksCount)} blocks`} />
        <MetricCard icon={ShieldCheck} label="Share Efficiency" value={`${formatNumber(efficiency, 1)}%`} hint={`${formatNumber(accepted)} accepted / ${formatNumber(rejected)} rejected`} tone="amber" />
      </section>
      <Panel title="Worker Breakdown" icon={Pickaxe}>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Worker</th>
                <th>{modeLabel === "pool" ? "1h Shares" : "Solo Shares"}</th>
                <th>Blocks Found</th>
              </tr>
            </thead>
            <tbody>
              {workers.map((worker) => {
                return (
                  <tr key={`${worker.address}:${worker.worker}`}>
                    <td>{worker.worker || "unnamed"}</td>
                    <td>{formatNumber(worker.score)}</td>
                    <td>{formatNumber(worker.blocks_found)}</td>
                  </tr>
                );
              })}
              {!workers.length && <EmptyRow cols={3} text="No workers with shares in the last 5 minutes." />}
            </tbody>
          </table>
        </div>
      </Panel>
      <Panel title="Recent Payouts" icon={Wallet}>
        {recentPayouts.length ? (
          <div className="payout-list">
            {recentPayouts.map((payout) => (
              <div className="payout-row" key={`${payout.height}:${payout.hash}`}>
                <div className="payout-block">
                  <span>Block</span>
                  <strong>#{formatNumber(payout.height)} <span className={`mode-badge ${modeLabel}`}>({modeLabel})</span></strong>
                </div>
                <span className="payout-age"><Clock3 size={14} /> {formatAge(payout.timestamp)} ago</span>
                <div className="payout-amount">
                  <span>Paid</span>
                  <strong>{formatGmds(payout.value)}</strong>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="empty-text">No payouts in the latest 10 pool blocks.</p>
        )}
      </Panel>
    </div>
  );
}

function BlocksView({ blocks }) {
  return (
    <Panel title="Recent Blocks & Payouts" icon={Blocks}>
      <BlockList blocks={blocks || []} />
    </Panel>
  );
}

function Hashdraw() {
  const [selectedRound, setSelectedRound] = useState(null);
  const [historyIndex, setHistoryIndex] = useState(0);
  const [rollLookupOpen, setRollLookupOpen] = useState(false);
  const [participateOpen, setParticipateOpen] = useState(false);
  const [savedEntry, setSavedEntry] = useState(() => {
    try {
      const raw = window.localStorage.getItem(HASHDRAW_ENTRY_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });
  const [hashdrawData, setHashdrawData] = useState(null);
  const [hashdrawHistory, setHashdrawHistory] = useState(null);
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const [statusRes, historyRes] = await Promise.all([
          fetch(`${HASHDRAW_API_URL}/status`, { cache: "no-store" }),
          fetch(`${HASHDRAW_API_URL}/history`, { cache: "no-store" }),
        ]);
        if (!statusRes.ok || !historyRes.ok) throw new Error("Hashdraw backend unavailable");
        const [statusJson, historyJson] = await Promise.all([statusRes.json(), historyRes.json()]);
        if (!cancelled) {
          setHashdrawData(statusJson);
          setHashdrawHistory(historyJson);
        }
      } catch {
        if (!cancelled) {
          setHashdrawData(null);
          setHashdrawHistory(null);
        }
      }
    };
    load();
    const timer = window.setInterval(load, 5000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  const liveRound = hashdrawData?.current_round;
  const participants = liveRound
    ? (liveRound.participants || []).map((participant) => ({
      address: participant.address,
      gmds: Number(participant.total_gmds || 0),
      rolls: Number(participant.rolls || 0),
    }))
    : HASHDRAW_ROUND.participants.map(([address, gmds]) => ({
      address,
      gmds,
      rolls: Math.floor(gmds),
    }));
  const activeParticipants = participants.filter((participant) => participant.rolls > 0);
  const totalGmds = liveRound ? Number(liveRound.total_received_mds || 0) / HASHDRAW_MDS_PER_GMDS : participants.reduce((sum, participant) => sum + participant.gmds, 0);
  const poolBalanceMds = BigInt(hashdrawData?.deposit_balance_mds || 0);
  const poolBalanceGmds = Number(poolBalanceMds) / HASHDRAW_MDS_PER_GMDS;
  const rollSizeGmds = Number(hashdrawData?.roll_size_mds || HASHDRAW_MDS_PER_GMDS) / HASHDRAW_MDS_PER_GMDS;
  const rollSizeLabel = `Minimum ${formatNumber(rollSizeGmds, rollSizeGmds < 1 ? 3 : 2)} gMDS`;
  const totalRolls = liveRound ? Number(liveRound.total_rolls || 0) : participants.reduce((sum, participant) => sum + participant.rolls, 0);
  const pendingRolls = liveRound ? Number(liveRound.pending_rolls || 0) : 0;
  const resolvedRolls = liveRound ? Number(liveRound.resolved_rolls || 0) : 0;
  const winOdds = Number(hashdrawData?.win_odds || 10000);
  const winnerValue = poolBalanceMds * 9n / 10n;
  const carryValue = poolBalanceMds / 20n;
  const seedCommitment = liveRound?.seed_commitment || HASHDRAW_ROUND.seedCommitment;
  const anchorBlock = liveRound?.anchor_block || HASHDRAW_ROUND.futureBlockHeight;
  const roundState = liveRound?.state?.toLowerCase() || "waiting";
  const hasHashdrawServerData = Boolean(liveRound);
  const isRoundEnded = ["settling", "consolidating", "cooldown", "closed", "settled"].includes(roundState);
  const isRoundSettling = roundState === "settling";
  const isRoundConsolidating = roundState === "consolidating";
  const isRoundCooldown = roundState === "cooldown";
  const isRoundOpen = roundState === "open";
  const isRoundPending = !hasHashdrawServerData || roundState === "waiting";
  const openingBlock = Number(liveRound?.next_round_start_block || liveRound?.start_block || HASHDRAW_ROUND.futureBlockHeight);
  const openedBlock = Number(liveRound?.start_block || HASHDRAW_ROUND.futureBlockHeight);
  const statusLabel = isRoundPending ? "Opening soon" : (isRoundOpen ? "Open" : (isRoundSettling ? "Payout" : (isRoundConsolidating ? "Optimizing" : (isRoundCooldown ? "Cooldown" : "Opening"))));
  const statusValue = isRoundPending
    ? (openingBlock > 0 ? `After #${formatNumber(openingBlock)}` : "Waiting")
    : (isRoundOpen ? `Since #${formatNumber(openedBlock)}` : (isRoundSettling ? "Pending" : (isRoundConsolidating ? "Wallet cleanup" : (openingBlock > 0 ? `Block #${formatNumber(openingBlock)}` : "Block n/a"))));
  const statusHint = liveRound
    ? (isRoundPending ? `round #${formatNumber(liveRound.id)}` : (isRoundSettling ? "waiting for payout tx" : (isRoundConsolidating ? "reducing wallet fragments" : (isRoundEnded ? `round #${formatNumber(liveRound.id)} ended` : `${formatNumber(pendingRolls)} pending rolls`))))
    : "waiting for server";
  const isRoundPaused = isRoundSettling || isRoundConsolidating;
  const participantLabel = isRoundPaused ? "Winner decided" : (isRoundPending ? "Opening soon" : "Participants");
  const participantValue = isRoundPaused ? "Paused" : (isRoundPending ? "Opening soon" : formatNumber(activeParticipants.length));
  const participantHint = isRoundPaused ? "do not deposit now" : (isRoundPending ? "Waiting for the first open round" : `${formatNumber(totalRolls)} rolls, ${formatNumber(resolvedRolls)} checked`);
  const poolLabel = isRoundSettling ? "Payout Pending" : (isRoundConsolidating ? "Wallet Cleanup" : (isRoundPending ? "Opening soon" : "Pool Size"));
  const poolValue = isRoundPending ? "Opening soon" : formatGmdsDecimal(poolBalanceGmds);
  const poolHint = isRoundSettling ? "winner has been found" : (isRoundConsolidating ? "reducing UTXOs before next round" : undefined);
  const winnerLabel = isRoundPaused ? "Winning Share" : (isRoundPending ? "Opening soon" : "Winner Share");
  const winnerShareValue = isRoundPending ? "Opening soon" : formatGmds(winnerValue);
  const winnerHint = isRoundSettling ? "awaiting payout tx" : (isRoundConsolidating ? "payout done, cleanup pending" : (isRoundPending ? "Waiting for the first open round" : "90% of pool balance"));
  const topParticipants = [...participants]
    .sort((a, b) => b.gmds - a.gmds)
    .slice(0, 10);
  const roundHistory = hashdrawHistory
    ? hashdrawHistory
      .filter((round) => round.settlement)
      .slice(0, 10)
      .map((round) => ({
        id: round.id,
        winningRoll: round.settlement.winning_roll,
        winnerAddress: round.settlement.winner_address,
        payoutTx: round.settlement.payout_tx,
        payoutPending: round.settlement.payout_tx === "pending" || String(round.settlement.payout_tx || "").startsWith("commit:"),
        revealedSeedHash: round.settlement.revealed_seed_hash,
        seedCommitment: round.settlement.seed_commitment,
        anchorBlock: round.settlement.anchor_block,
        anchorBlockHash: round.settlement.anchor_block_hash,
        payoutMds: round.settlement.payout_mds,
        carryMds: round.settlement.carry_mds,
        devMds: round.settlement.dev_mds,
      }))
    : HASHDRAW_ROUND_HISTORY;
  const activeHistoryRound = roundHistory[historyIndex] || roundHistory[0] || null;
  useEffect(() => {
    setHistoryIndex((index) => Math.min(index, Math.max(roundHistory.length - 1, 0)));
  }, [roundHistory.length]);
  function rememberEntry(entry) {
    setSavedEntry(entry);
    try {
      window.localStorage.setItem(HASHDRAW_ENTRY_KEY, JSON.stringify(entry));
    } catch {
      // Browser storage can fail in private contexts; the generated entry still works for this session.
    }
  }

  return (
    <div className="stack">
      <Panel title="Hashdraw" icon={Gem}>
        <div className={`hashdraw-participate ${isRoundPaused ? "settling" : ""}`}>
          <div className="hashdraw-address-main">
            <span>Participate</span>
            {isRoundPaused ? (
              <>
                <strong>{isRoundConsolidating ? "Payout complete. Wallet cleanup pending." : "Winner found. Payout pending."}</strong>
                <code>Deposits are paused until the next round opens.</code>
              </>
            ) : savedEntry?.deposit_address && isRoundOpen ? (
              <>
                <strong>Your deposit address:</strong>
                <code>{savedEntry.deposit_address}</code>
              </>
            ) : (
              <strong>{isRoundPending ? "Opening soon" : "Create a deposit address tied to your payout wallet."}</strong>
            )}
            <div className="hashdraw-address-meta">
              {isRoundPaused ? (
                <>
                  <strong>Do not deposit</strong>
                  <strong>Winner decided</strong>
                  <strong>{isRoundConsolidating ? "Cleanup pending" : "Payout pending"}</strong>
                </>
              ) : isRoundOpen ? (
                <>
                  <strong>{rollSizeLabel}</strong>
                  <strong>Permanent</strong>
                  {savedEntry?.payout_address && <strong>Pays {shortHash(savedEntry.payout_address, 12, 8)}</strong>}
                </>
              ) : (
                <strong>Opening soon</strong>
              )}
            </div>
          </div>
          <div className="hashdraw-action-row">
            {savedEntry?.deposit_address && isRoundOpen && <CopyButton value={savedEntry.deposit_address} />}
            <button className="primary-button hashdraw-lookup-button" onClick={() => setParticipateOpen(true)} disabled={isRoundPaused}>
              <Gem size={15} />
              <span>{isRoundPaused ? "Paused" : (savedEntry?.deposit_address ? "Change" : "Participate")}</span>
            </button>
            <button className="secondary-button hashdraw-lookup-button" onClick={() => setRollLookupOpen(true)}>
              <Search size={15} />
              <span>Check rolls</span>
            </button>
          </div>
        </div>
        <section className="metric-grid">
          <MetricCard
            icon={Users}
            label={participantLabel}
            value={participantValue}
            hint={participantHint}
            tone={isRoundPaused ? "amber" : "green"}
          />
          <MetricCard
            icon={Wallet}
            label={poolLabel}
            value={poolValue}
            hint={poolHint}
            tone={isRoundPaused ? "amber" : ""}
          />
          <MetricCard
            icon={Trophy}
            label={winnerLabel}
            value={winnerShareValue}
            hint={winnerHint}
            tone="green"
          />
          <MetricCard icon={Timer} label={statusLabel} value={statusValue} hint={statusHint} tone="amber" />
        </section>
      </Panel>

      <Panel title="Top Participants" icon={Users}>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Address</th>
                <th>Total</th>
                <th>Rolls</th>
              </tr>
            </thead>
            <tbody>
              {topParticipants.map((participant) => (
                <tr key={participant.address}>
                  <td><code>{shortHash(participant.address, 14, 10)}</code></td>
                  <td>{formatGmdsDecimal(participant.gmds)}</td>
                  <td>{formatNumber(participant.rolls)}</td>
                </tr>
              ))}
              {!topParticipants.length && <EmptyRow cols={3} text="No Hashdraw deposits yet." />}
            </tbody>
          </table>
        </div>
      </Panel>

      <section className="hashdraw-grid">
        <Panel title="Round Split" icon={Wallet}>
          <div className="split-list">
            <div><span>{isRoundPaused ? "Winner decided" : "Winner"}</span><strong>{isRoundPending ? "Opening soon" : formatGmds(winnerValue)}</strong></div>
            <div><span>{isRoundPaused ? "Next round paused" : "Next round"}</span><strong>{isRoundSettling ? "Payout first" : (isRoundConsolidating ? "Cleanup first" : (isRoundPending ? "Opening soon" : formatGmds(carryValue)))}</strong></div>
            <div><span>Dev / pool</span><strong>{isRoundPending ? "Opening soon" : formatGmds(carryValue)}</strong></div>
          </div>
        </Panel>
        <Panel title="Verification" icon={ShieldCheck}>
          <div className="verify-stack">
            <div className="verify-code">
              <span>Seed commitment</span>
              <code>{isRoundPending ? "waiting.." : (hasHashdrawServerData ? seedCommitment : "Waiting for server")}</code>
            </div>
            <dl className="detail-list">
              <div><dt>Challenge block</dt><dd>{isRoundPending ? "waiting.." : (hasHashdrawServerData ? `#${formatNumber(anchorBlock)}` : "Waiting for server")}</dd></div>
              <div><dt>Roll odds</dt><dd>{isRoundPending ? "waiting.." : `1 / ${formatNumber(winOdds)}`}</dd></div>
            </dl>
          </div>
        </Panel>
      </section>
      <Panel title="FAQ" icon={ShieldCheck}>
        <div className="faq-list">
          <details>
            <summary>How do I participate?</summary>
            <p>Open Participate, enter your payout address, then send gMDS to the deposit address shown for you. Keep that deposit address; it stays tied to your payout wallet.</p>
          </details>
          <details>
            <summary>How is the seed commitment made?</summary>
            <p>
              At round creation, Hashdraw requests 32 bytes (256 bits) from the server operating system's secure entropy source through a cryptographically secure random generator. Hashdraw publishes only its BLAKE3 hash:
              <br />
              <code>seed_commitment = BLAKE3(secret_seed)</code>
              <br />
              The secret seed stays hidden until the result is resolved. The future anchor block hash is mixed into each roll later, so anyone can hash the revealed seed and confirm the commitment, then recompute the rolls using the public anchor block.
            </p>
          </details>
          <details>
            <summary>How is the winning roll made?</summary>
            <p>
              For each roll, Hashdraw computes:
              <br />
              <code>roll_hash = BLAKE3(secret_seed || anchor_block_hash || round_id || deposit_group || coin_ids || payout_address || roll_index)</code>
              <br />
              <code>roll_value = little_endian(first 8 bytes of roll_hash) % win_odds</code>
              <br />
              The roll wins only when <code>roll_value = 0</code>. For example, <code>win_odds = 1000</code> gives each roll a 1 in 1000 chance.
            </p>
          </details>
          <details>
            <summary>How can I verify fairness?</summary>
            <p>The seed commitment is published before rolls resolve. After a win, the revealed seed hash must match that commitment, and the public result block hash lets anyone recompute the same roll values.</p>
          </details>
          <details>
            <summary>When should I not deposit?</summary>
            <p>Do not deposit while a winner is decided, payout is pending, wallet cleanup is running, or the round is not open. The page pauses participation during those states.</p>
          </details>
        </div>
      </Panel>
      <Panel title="Round History" icon={Trophy}>
        <div className="round-history-shell">
          <div className="round-history-nav">
            <span>{roundHistory.length ? `${formatNumber(historyIndex + 1)} / ${formatNumber(roundHistory.length)}` : "0 / 0"}</span>
            <div>
              <button
                className="icon-btn compact"
                type="button"
                aria-label="Previous Hashdraw round"
                disabled={!roundHistory.length || historyIndex <= 0}
                onClick={() => setHistoryIndex((index) => Math.max(0, index - 1))}
              >
                &lt;
              </button>
              <button
                className="icon-btn compact"
                type="button"
                aria-label="Next Hashdraw round"
                disabled={!roundHistory.length || historyIndex >= roundHistory.length - 1}
                onClick={() => setHistoryIndex((index) => Math.min(roundHistory.length - 1, index + 1))}
              >
                &gt;
              </button>
            </div>
          </div>
          {activeHistoryRound ? (
            <button className="round-card round-card-featured" onClick={() => setSelectedRound(activeHistoryRound)}>
              <div className="round-card-head">
                <strong>Round #{formatNumber(activeHistoryRound.id)}</strong>
                <span>roll {formatNumber(activeHistoryRound.winningRoll)}</span>
              </div>
              <dl>
                <div><dt>Winner</dt><dd>{shortHash(activeHistoryRound.winnerAddress, 12, 8)}</dd></div>
                <div><dt>Winner payout</dt><dd>{formatGmds(activeHistoryRound.payoutMds)}</dd></div>
                <div><dt>Next-round pool</dt><dd>{formatGmds(activeHistoryRound.carryMds)}</dd></div>
                <div><dt>Dev / pool</dt><dd>{formatGmds(activeHistoryRound.devMds)}</dd></div>
                <div><dt>Payout tx</dt><dd>{activeHistoryRound.payoutPending ? "pending" : shortHash(activeHistoryRound.payoutTx, 12, 8)}</dd></div>
                <div><dt>Revealed seed hash</dt><dd>{shortHash(activeHistoryRound.revealedSeedHash, 12, 8)}</dd></div>
              </dl>
            </button>
          ) : (
            <p className="empty-text">No settled Hashdraw rounds yet.</p>
          )}
        </div>
      </Panel>
      {selectedRound && <HashdrawRoundModal round={selectedRound} onClose={() => setSelectedRound(null)} />}
      {participateOpen && <HashdrawParticipateModal initialEntry={savedEntry} rollSizeLabel={rollSizeLabel} onEntryReady={rememberEntry} onClose={() => setParticipateOpen(false)} />}
      {rollLookupOpen && <HashdrawRollLookupModal initialAddress={savedEntry?.payout_address || ""} autoRun={Boolean(savedEntry?.payout_address)} onClose={() => setRollLookupOpen(false)} />}
    </div>
  );
}

function HashdrawRollLookupModal({ onClose, initialAddress = "", autoRun = false }) {
  const [address, setAddress] = useState(initialAddress);
  const [status, setStatus] = useState("idle");
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");

  async function lookupAddress(rawAddress) {
    const normalized = rawAddress.trim().toLowerCase();
    if (!/^[a-f0-9]{64,72}$/.test(normalized)) {
      setError("Enter a 64 or 72 character Midstate address.");
      setResult(null);
      setStatus("idle");
      return;
    }
    setStatus("loading");
    setError("");
    setResult(null);
    try {
      const response = await fetch(`${HASHDRAW_API_URL}/address/${normalized}`, { cache: "no-store" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      setResult(await response.json());
      setStatus("ready");
    } catch {
      setError("No roll history found for that address yet.");
      setStatus("idle");
    }
  }

  function lookup(event) {
    event.preventDefault();
    lookupAddress(address);
  }

  useEffect(() => {
    if (autoRun && initialAddress) lookupAddress(initialAddress);
  }, [autoRun, initialAddress]);

  const rounds = result?.rounds || [];
  const wonRounds = rounds.filter((round) => round.won);

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <section className="confirm-modal" role="dialog" aria-modal="true" aria-label="Check Hashdraw rolls" onClick={(event) => event.stopPropagation()}>
        <div className="confirm-head">
          <div>
            <Search size={18} />
            <h2>Check Rolls</h2>
          </div>
          <button className="icon-btn" onClick={onClose} title="Close roll lookup">
            <X size={18} />
          </button>
        </div>
        <form className="roll-lookup-form" onSubmit={lookup}>
          <label>
            <span>Your address</span>
            <input value={address} onChange={(event) => setAddress(event.target.value)} placeholder="Paste Midstate address" />
          </label>
          <button className="secondary-button" type="submit" disabled={status === "loading"}>
            {status === "loading" ? "Checking..." : "Check"}
          </button>
        </form>
        {error && <p className="empty-text">{error}</p>}
        {result && (
          <div className="roll-lookup-result">
            <section className="metric-grid">
              <MetricCard icon={Wallet} label="Deposited" value={formatGmdsDecimal(result.total_gmds, 3)} hint={`${formatNumber(result.total_rolls)} total rolls`} />
              <MetricCard icon={Trophy} label="Won" value={formatNumber(wonRounds.length)} hint={wonRounds.length ? "winning round found" : "no win yet"} tone={wonRounds.length ? "green" : ""} />
            </section>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Round</th>
                    <th>Deposit</th>
                    <th>Rolls</th>
                    <th>Result block</th>
                    <th>Confirmations</th>
                    <th>Result</th>
                  </tr>
                </thead>
                <tbody>
                  {rounds.map((round) => (
                    <tr key={round.deposit_id || `${round.round_id}-${round.anchor_block}-${round.total_mds}`}>
                      <td>#{formatNumber(round.round_id)}</td>
                      <td>{formatGmdsDecimal(round.total_gmds, 3)}</td>
                      <td>{formatNumber(round.rolls)}</td>
                      <td>{round.anchor_block ? `#${formatNumber(round.anchor_block)}` : "n/a"}</td>
                      <td>
                        {Number(round.pending_rolls || 0) > 0
                          ? `${formatNumber(Math.min(Number(round.progress_blocks || 0), Number(round.progress_total_blocks || 6)))}/${formatNumber(Number(round.progress_total_blocks || 6))}`
                          : "Done"}
                      </td>
                      <td>
                        {round.won
                          ? `Won ${formatGmds(round.payout_mds)}`
                          : (Number(round.pending_rolls || 0) > 0 ? "Pending" : "No win")}
                      </td>
                    </tr>
                  ))}
                  {!rounds.length && <EmptyRow cols={6} text="No deposits found for this address." />}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

function HashdrawParticipateModal({ onClose, initialEntry, rollSizeLabel = "Minimum 1 gMDS", onEntryReady }) {
  const [payoutAddress, setPayoutAddress] = useState(initialEntry?.payout_address || "");
  const [status, setStatus] = useState("idle");
  const [entry, setEntry] = useState(initialEntry || null);
  const [error, setError] = useState("");

  async function createEntry(event) {
    event.preventDefault();
    const normalized = payoutAddress.trim().toLowerCase();
    if (!/^[a-f0-9]{64,72}$/.test(normalized)) {
      setError("Enter a 64 or 72 character Midstate address.");
      setEntry(null);
      return;
    }
    setStatus("loading");
    setError("");
    setEntry(null);
    try {
      const response = await fetch(`${HASHDRAW_API_URL}/entry`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ payout_address: normalized }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error || `HTTP ${response.status}`);
      setEntry(data);
      onEntryReady?.(data);
      setStatus("ready");
    } catch (err) {
      setError(err.message || "Could not create Hashdraw entry.");
      setStatus("idle");
    }
  }

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <section className="confirm-modal" role="dialog" aria-modal="true" aria-label="Participate in Hashdraw" onClick={(event) => event.stopPropagation()}>
        <div className="confirm-head">
          <div>
            <Gem size={18} />
            <h2>Participate</h2>
          </div>
          <button className="icon-btn" onClick={onClose} title="Close participate">
            <X size={18} />
          </button>
        </div>
        <form className="participate-form" onSubmit={createEntry}>
          <label className="participate-field">
            <span>Payout address</span>
            <input value={payoutAddress} onChange={(event) => setPayoutAddress(event.target.value)} placeholder="Paste your payout address" />
          </label>
          <button className="primary-button participate-submit" type="submit" disabled={status === "loading"}>
            <Gem size={15} />
            <span>{status === "loading" ? "Creating..." : (entry ? "Update" : "Create")}</span>
          </button>
        </form>
        {error && <p className="empty-text">{error}</p>}
        {entry && (
          <div className="participate-result">
            <div className="participate-result-head">
              <div>
                <Wallet size={17} />
                <span>Deposit address</span>
              </div>
              <CopyButton value={entry.deposit_address} />
            </div>
            <div className="participate-address">
              <code>{entry.deposit_address}</code>
            </div>
            <div className="hashdraw-address-meta participate-meta">
              <strong>{rollSizeLabel}</strong>
              <strong>Reusable</strong>
              <strong>Pays {shortHash(entry.payout_address, 12, 8)}</strong>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

function HashdrawRoundModal({ round, onClose }) {
  const payoutLabel = round.payoutPending ? "pending" : round.payoutTx;
  const [verification, setVerification] = useState(null);
  const [verificationStatus, setVerificationStatus] = useState("idle");
  const [verificationError, setVerificationError] = useState("");

  async function verifyFairness() {
    setVerificationStatus("loading");
    setVerificationError("");
    try {
      const response = await fetch(`${HASHDRAW_API_URL}/verify/${round.id}`, { cache: "no-store" });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error || `Verification failed (HTTP ${response.status})`);
      setVerification(data);
      setVerificationStatus("done");
    } catch (error) {
      setVerification(null);
      setVerificationError(error.message || "Could not verify this round.");
      setVerificationStatus("error");
    }
  }

  const verificationPassed = verification
    && verification.commitment_matches
    && verification.winning_roll_matches
    && verification.winner_matches;

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <section className="confirm-modal" role="dialog" aria-modal="true" aria-label={`Hashdraw round ${round.id} confirmation`} onClick={(event) => event.stopPropagation()}>
        <div className="confirm-head">
          <div>
            <Trophy size={18} />
            <h2>Round #{formatNumber(round.id)}</h2>
          </div>
          <button className="icon-btn" onClick={onClose} title="Close confirmation">
            <X size={18} />
          </button>
        </div>
        <dl className="confirm-list">
          <div><dt>Winning roll</dt><dd>{formatNumber(round.winningRoll)}</dd></div>
          <div><dt>Winner</dt><dd><code>{round.winnerAddress}</code></dd></div>
          <div><dt>Winner payout</dt><dd>{formatGmds(round.payoutMds)}</dd></div>
          <div><dt>Next-round pool</dt><dd>{formatGmds(round.carryMds)}</dd></div>
          <div><dt>Dev / pool</dt><dd>{formatGmds(round.devMds)}</dd></div>
          <div><dt>Payout tx</dt><dd><code>{payoutLabel}</code></dd></div>
          <div><dt>Revealed seed hash</dt><dd><code>{round.revealedSeedHash}</code></dd></div>
          <div><dt>Seed commitment</dt><dd><code>{round.seedCommitment}</code></dd></div>
          <div><dt>Winning block</dt><dd>#{formatNumber(round.anchorBlock)}</dd></div>
          <div><dt>Anchor hash</dt><dd><code>{round.anchorBlockHash}</code></dd></div>
        </dl>
        <ol className="verify-steps">
          <li>Confirm the revealed seed hash equals the seed commitment.</li>
          <li>Use the anchor block hash and round number to recompute the draw hash.</li>
          <li>Apply modulo total rolls and match the winning roll to the deposit list.</li>
        </ol>
        <button className="secondary-button verify-action" type="button" onClick={verifyFairness} disabled={verificationStatus === "loading"}>
          <ShieldCheck size={16} />
          <span>{verificationStatus === "loading" ? "Verifying..." : "Verify fairness"}</span>
        </button>
        {verificationStatus === "error" && <p className="verify-error">{verificationError}</p>}
        {verification && (
          <div className={`verify-result ${verificationPassed ? "passed" : "failed"}`}>
            <strong>{verificationPassed ? "Verification passed" : "Verification failed"}</strong>
            <dl className="confirm-list">
              <div><dt>Seed commitment</dt><dd>{verification.commitment_matches ? "Match" : "Mismatch"}</dd></div>
              <div><dt>Winning roll</dt><dd>{formatNumber(verification.recomputed_winning_roll)} / {formatNumber(verification.winning_roll)}</dd></div>
              <div><dt>Winner address</dt><dd><code>{verification.winner_address || "n/a"}</code><br />{verification.winner_matches ? "Match" : "Mismatch"}</dd></div>
              <div><dt>Deposits checked</dt><dd>{formatNumber(verification.deposits_checked)}</dd></div>
              <div><dt>Revealed seed</dt><dd><code>{verification.revealed_seed}</code></dd></div>
              <div><dt>Block hash</dt><dd><code>{verification.anchor_block_hash}</code></dd></div>
            </dl>
          </div>
        )}
      </section>
    </div>
  );
}

function Connect() {
  const [platform, setPlatform] = useState("linux");
  const [miningMode, setMiningMode] = useState("pool");
  const [address, setAddress] = useState("");
  const [worker, setWorker] = useState("rig-1");
  const payoutAddress = address.trim() || "<YOUR_PAYOUT_ADDRESS>";
  const workerName = worker.trim() || "rig-1";
  const download = MINER_DOWNLOADS.find((item) => item.id === platform);
  const mode = MINING_MODES.find((item) => item.id === miningMode) || MINING_MODES[0];
  const linuxCommand = `./midstate-native-cuda-miner \\
  -o ${mode.endpoint} \\
  -a ${payoutAddress} \\
  -w ${workerName}`;
  const windowsCommand = `.\\midstate-native-cuda-miner.exe \`
  -o ${mode.endpoint} \`
  -a ${payoutAddress} \`
  -w ${workerName}`;
  const command = platform === "windows" ? windowsCommand : linuxCommand;
  const linuxInstallCommand = `rm -rf midstate-native-cuda-miner-linux-x86_64-cuda12 midstate-native-cuda-miner-linux-x86_64-cuda12.tar.gz
wget -O midstate-native-cuda-miner-linux-x86_64-cuda12.tar.gz ${MINER_DOWNLOADS[0].href}
tar -xzf midstate-native-cuda-miner-linux-x86_64-cuda12.tar.gz
cd midstate-native-cuda-miner-linux-x86_64-cuda12
chmod +x ./midstate-native-cuda-miner`;
  const windowsInstallCommand = `Invoke-WebRequest -Uri "${MINER_DOWNLOADS[1].href}" -OutFile "midstate-native-cuda-miner-windows-x86_64-cuda12.zip"
Expand-Archive -Force "midstate-native-cuda-miner-windows-x86_64-cuda12.zip" ".\\midstate-native-cuda-miner-windows-x86_64-cuda12"
cd .\\midstate-native-cuda-miner-windows-x86_64-cuda12`;
  const installCommand = platform === "windows" ? windowsInstallCommand : linuxInstallCommand;

  return (
    <div className="stack">
      <Panel title="Connect Miner" icon={Terminal} action={<CopyButton value={command} />}>
        <PoolAnnouncement />
        <div className="platform-picker" role="tablist" aria-label="Mining mode">
          {MINING_MODES.map((item) => (
            <button
              className={`platform-button ${miningMode === item.id ? "active" : ""}`}
              onClick={() => setMiningMode(item.id)}
              key={item.id}
              role="tab"
              aria-selected={miningMode === item.id}
            >
              <span>{item.label}</span>
            </button>
          ))}
        </div>
        <div className="platform-picker" role="tablist" aria-label="Operating system">
          {MINER_DOWNLOADS.map((download) => (
            <button
              className={`platform-button ${platform === download.id ? "active" : ""}`}
              onClick={() => setPlatform(download.id)}
              key={download.label}
              role="tab"
              aria-selected={platform === download.id}
            >
              <span>{download.label}</span>
            </button>
          ))}
        </div>
        <a className="download-button" href={download.href} rel="noreferrer" target="_blank">
          <Download size={16} />
          <span>Download miner {MINER_RELEASE_TAG} for {download.label}</span>
        </a>
        <div className="connection-fields">
          <label>
            <span>Stratum endpoint</span>
            <div className="readonly-field">{mode.endpoint}</div>
          </label>
          <label>
            <span>Payout address</span>
            <input value={address} onChange={(event) => setAddress(event.target.value)} placeholder="Your Midstate payout address" />
          </label>
          <label>
            <span>Worker name</span>
            <input value={worker} onChange={(event) => setWorker(event.target.value)} placeholder="rig-1" />
          </label>
        </div>
        <div className="reward-method">
          <ShieldCheck size={17} />
          <div>
            <strong>{mode.title}</strong>
            <span>{mode.description}</span>
          </div>
        </div>
        <div className="command-section">
          <div className="command-section-head">
            <strong>Install</strong>
            <CopyButton value={installCommand} />
          </div>
          <pre className="command-block">{installCommand}</pre>
        </div>
        <div className="command-section">
          <div className="command-section-head">
            <strong>Run</strong>
            <CopyButton value={command} />
          </div>
          <pre className="command-block">{command}</pre>
        </div>
      </Panel>
      <Panel title="Miner Settings" icon={Gauge}>
        <div className="option-list">
          {MINER_OPTIONS.map((option) => (
            <div className="option-row" key={option.flag}>
              <code>{option.flag}</code>
              <strong>{option.value}</strong>
              <span>{option.description}</span>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
}

function MetricCard({ icon: Icon, label, value, hint, tone = "" }) {
  return (
    <article className={`metric-card ${tone}`}>
      <div className="metric-head">
        <Icon size={18} />
        <span>{label}</span>
      </div>
      <strong>{value}</strong>
      <small>{hint}</small>
    </article>
  );
}

function Panel({ title, icon: Icon, action, children }) {
  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <Icon size={18} />
          <h2>{title}</h2>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function BlockList({ blocks, stats, compact = false }) {
  if (!blocks.length) return <p className="empty-text">No blocks found yet. Keep hashing.</p>;
  return (
    <div className={compact ? "block-list compact" : "block-list"}>
      {blocks.map((block) => {
        const blockStats = block.sourceStats || stats || {};
        const effort = currentEffort(blockStats);
        const paid = (block.payouts || []).reduce((sum, payout) => sum + Number(payout.value || 0), 0);
        const payoutAddressCount = new Set(
          (block.payouts || [])
            .map((payout) => payout.address?.toLowerCase())
            .filter(Boolean),
        ).size;
        const minerCount = Math.max(0, payoutAddressCount - 1);
        const expectedShares = expectedSharesForTarget(block.net_target || blockStats.network_target, blockStats.share_target) || effort.expectedShares;
        const rawBlockScore = Number(block.total_score || block.score || 0);
        const hasBlockScore = rawBlockScore > 0;
        const effortPercent = hasBlockScore && expectedShares > 0 ? (rawBlockScore / expectedShares) * 100 : null;
        const minerLabel = minerCount === 1 ? "miner" : "miners";
        return (
          <article className="block-row" key={`${block.height}:${block.hash}`}>
            <div className="block-main">
              <span className="height">#{formatNumber(block.height)} <span className={`mode-badge ${block.mode || "pool"}`}>({block.mode || "pool"})</span></span>
              <span className="block-hash">{shortHash(block.hash, 12, 10)}</span>
            </div>
            <div className="block-meta">
              <span><Clock3 size={14} /> {formatAge(block.timestamp || block.block_ts)}</span>
              <span>{formatMds(paid)} paid</span>
              <span>{formatNumber(minerCount)} {minerLabel}</span>
              <span>{effortPercent === null ? "n/a effort" : `${formatNumber(effortPercent, effortPercent < 10 ? 2 : 1)}% effort`}</span>
            </div>
          </article>
        );
      })}
    </div>
  );
}

function CopyButton({ value }) {
  const [done, setDone] = useState(false);
  async function copy() {
    await navigator.clipboard.writeText(value || "");
    setDone(true);
    window.setTimeout(() => setDone(false), 1200);
  }
  return (
    <button className={`icon-btn copy-btn ${done ? "done" : ""}`} onClick={copy} title={done ? "Copied" : "Copy"} aria-label={done ? "Copied" : "Copy"}>
      <span className="copy-icon-swap" aria-hidden="true">
        <Copy size={17} className="copy-icon copy-icon-copy" />
        <CheckCircle2 size={17} className="copy-icon copy-icon-check" />
      </span>
    </button>
  );
}

function Notice({ tone, title, body }) {
  return (
    <div className={`notice ${tone}`}>
      <strong>{title}</strong>
      <span>{body}</span>
    </div>
  );
}

function Skeleton() {
  return (
    <div className="skeleton-grid">
      {Array.from({ length: 8 }).map((_, index) => <div className="skeleton" key={index} />)}
    </div>
  );
}

function InlineSkeleton({ label = "Loading" }) {
  return <span className="inline-skeleton" aria-label={label} title={label} />;
}

function MiniStat({ label, value, mono }) {
  return (
    <div className="mini-stat">
      <span>{label}</span>
      <strong className={mono ? "mono" : ""}>{value}</strong>
    </div>
  );
}

function EmptyRow({ cols, text }) {
  return (
    <tr>
      <td colSpan={cols} className="empty-cell">{text}</td>
    </tr>
  );
}

createRoot(document.getElementById("root")).render(<App />);
