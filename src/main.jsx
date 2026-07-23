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
  LayoutDashboard,
  Menu,
  Moon,
  Pickaxe,
  RefreshCcw,
  Search,
  Server,
  ShieldCheck,
  Star,
  Sun,
  Terminal,
  Users,
  Wallet,
  X,
} from "lucide-react";
import "./styles.css";

const DEFAULT_STATS_URL = import.meta.env.VITE_POOL_STATS_URL || "/api/stats";
const STRATUM_URL = import.meta.env.VITE_STRATUM_URL || "stratum+tcp://midstate.hashlume.xyz:3333";
const POOL_ADDRESS = import.meta.env.VITE_POOL_ADDRESS || "48ce3e47b564f7d572f4a2305e466e454c77ea16276e4405eb06acc0487dcff0";
const BOOKMARKED_MINERS_KEY = "hashlume-bookmarked-miners";
const RATE_CACHE_KEY = "hashlume-live-rates";
const MINER_DOWNLOADS = [
  {
    id: "linux",
    label: "Linux",
    href: "https://github.com/hashlume/midstate-native-cuda-miner/releases/download/v0.3.0-cmp.2/midstate-native-cuda-miner-linux-x86_64-cuda12.tar.gz",
  },
  {
    id: "windows",
    label: "Windows",
    href: "https://github.com/hashlume/midstate-native-cuda-miner/releases/download/v0.3.0-cmp.2/midstate-native-cuda-miner-windows-x86_64-cuda12.zip",
  },
];
const MINER_OPTIONS = [
  {
    flag: "-o, --pool",
    value: "stratum+tcp://midstate.hashlume.xyz:3333",
    description: "Pool Stratum endpoint.",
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
    flag: "--blocks",
    value: "0",
    description: "Automatic CUDA grid sizing. Use a positive value only for benchmarking.",
  },
  {
    flag: "--threads",
    value: "128",
    description: "CUDA threads per block. Keep this a multiple of 32.",
  },
  {
    flag: "--chains-per-thread",
    value: "0",
    description: "Automatic nonce-chain selection. Set 1 or 2 only when benchmarking.",
  },
  {
    flag: "--batch",
    value: "131072",
    description: "Nonce work per GPU batch. Smaller reacts faster; larger can increase stale-work delay.",
  },
  {
    flag: "--max-submit-per-batch",
    value: "2",
    description: "Ordinary shares submitted from each completed batch. Block candidates always submit.",
  },
  {
    flag: "--max-outstanding-shares",
    value: "32",
    description: "Maximum submitted shares waiting for pool responses.",
  },
  {
    flag: "--response-timeout-secs",
    value: "120",
    description: "Reconnect when a submitted share has no response within this time. Set 0 to disable.",
  },
  {
    flag: "--protocol-debug",
    value: "Optional",
    description: "Print detailed Stratum messages for connection and share troubleshooting.",
  },
];

const navItems = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "miners", label: "Miners", icon: Users },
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
  return Number.isFinite(n) && n > 0 ? formatHashrate(n) : <InlineSkeleton label="Sampling" />;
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

function minerAddressFromPath(pathname) {
  const match = pathname.match(/^\/miner\/([a-f0-9]{64,72})\/?$/i);
  return match ? match[1].toLowerCase() : "";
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

function baseAddress(address = "") {
  const normalized = normalizeAddress(address);
  return normalized.length > 64 ? normalized.slice(0, 64) : normalized;
}

function displayMinerAddress(minerOrAddress = "") {
  if (typeof minerOrAddress === "string") return baseAddress(minerOrAddress);
  return baseAddress(minerOrAddress.display_address || minerOrAddress.base_address || minerOrAddress.address || "");
}

function loadRateCache() {
  try {
    const parsed = JSON.parse(localStorage.getItem(RATE_CACHE_KEY) || "{}");
    return {
      pool: Number(parsed.pool || 0),
      miners: new Map(Object.entries(parsed.miners || {})),
      workers: new Map(Object.entries(parsed.workers || {})),
    };
  } catch {
    return { pool: 0, miners: new Map(), workers: new Map() };
  }
}

function saveRateCache(rates) {
  try {
    localStorage.setItem(RATE_CACHE_KEY, JSON.stringify({
      pool: rates.pool || 0,
      miners: Object.fromEntries(rates.miners || []),
      workers: Object.fromEntries(rates.workers || []),
    }));
  } catch {
    // Ignore storage failures; live polling still works.
  }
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
      return Array.isArray(parsed) ? parsed.filter((item) => /^[a-f0-9]{64,72}$/i.test(item)) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    localStorage.setItem(BOOKMARKED_MINERS_KEY, JSON.stringify(bookmarks));
  }, [bookmarks]);

  function toggleBookmark(address) {
    const normalized = address?.trim().toLowerCase();
    if (!/^[a-f0-9]{64,72}$/.test(normalized)) return;
    setBookmarks((current) => (
      current.includes(normalized)
        ? current.filter((item) => item !== normalized)
        : [normalized, ...current]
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
  const previous = useRef(null);
  const successfulPolls = useRef(0);
  const history = useRef({ pool: [], miners: new Map(), workers: new Map() });
  const [rates, setRates] = useState(() => loadRateCache());

  useEffect(() => {
    let cancelled = false;
    let timer = null;

    async function load() {
      try {
        setStatus((s) => (s === "ready" ? "refreshing" : "loading"));
        const response = await fetch(url, { cache: "no-store" });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        if (cancelled) return;

        const now = Date.now();
        const nextRates = computeRates(data, previous.current, now, history.current);
        previous.current = { data, at: now, rates: nextRates };
        setRates(nextRates);
        saveRateCache(nextRates);
        setStats(data);
        setLastUpdated(now);
        setStatus("ready");
        setError("");
        successfulPolls.current += 1;
      } catch (err) {
        if (cancelled) return;
        setStatus("error");
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        const nextDelay = successfulPolls.current === 1 ? 2000 : 30000;
        timer = setTimeout(load, nextDelay);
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

function computeRates(data, previous, now, history) {
  const hashesPerShare = Number(data.hashes_per_share || data.hashesPerShare || 1);
  const poolScore = Number(data.total_score || 0);
  const poolRate = updateSeries(history.pool, now, poolScore, hashesPerShare);
  const minerRates = new Map();
  const workerRates = new Map();

  for (const miner of data.miners || []) {
    const key = miner.address;
    if (!history.miners.has(key)) history.miners.set(key, []);
    const rate = updateSeries(history.miners.get(key), now, Number(miner.score || 0), hashesPerShare);
    minerRates.set(key, rate || previous?.rates?.miners.get(key) || 0);
  }

  for (const worker of data.workers || []) {
    const key = `${worker.address}:${worker.worker}`;
    if (!history.workers.has(key)) history.workers.set(key, []);
    const rate = updateSeries(history.workers.get(key), now, Number(worker.score || 0), hashesPerShare);
    workerRates.set(key, rate || previous?.rates?.workers.get(key) || 0);
  }

  if (!previous) return { pool: 0, miners: minerRates, workers: workerRates };
  return { pool: poolRate || previous.rates.pool || 0, miners: minerRates, workers: workerRates };
}

function updateSeries(series, now, score, hashesPerShare) {
  series.push({ at: now, score });
  while (series.length > 1 && now - series[0].at > 120000) series.shift();
  const first = series[0];
  const last = series[series.length - 1];
  const elapsed = (last.at - first.at) / 1000;
  const delta = last.score - first.score;
  if (elapsed <= 0 || delta <= 0) return 0;
  return (delta * hashesPerShare) / elapsed;
}

function App() {
  const [theme, setTheme] = useTheme();
  const [minerRoute, setMinerRoute] = useState(() => minerAddressFromPath(window.location.pathname));
  const [view, setView] = useState(() => (minerAddressFromPath(window.location.pathname) ? "miner" : "overview"));
  const [query, setQuery] = useState("");
  const [mobileNav, setMobileNav] = useState(false);
  const [bookmarkedMiners, toggleBookmark] = useBookmarkedMiners();
  const { stats, rates, status, error, lastUpdated, refresh } = usePoolStats(DEFAULT_STATS_URL);

  const filteredMiners = useMemo(() => {
    const miners = stats?.miners || [];
    const q = query.trim().toLowerCase();
    if (!q) return miners;
    return miners.filter((miner) => addressMatches(miner.address, q) || miner.address.toLowerCase().includes(q));
  }, [stats, query]);

  const lastUpdatedLabel = lastUpdated ? new Date(lastUpdated).toLocaleTimeString() : "waiting";
  const stale = lastUpdated ? Date.now() - lastUpdated > 90000 : false;
  const routedMiner = findMinerByAddress(stats?.miners || [], minerRoute);

  useEffect(() => {
    if (!routedMiner || !minerRoute || minerRoute.length <= 64) return;
    const base = displayMinerAddress(routedMiner);
    window.history.replaceState({}, "", `/miner/${base}`);
    setMinerRoute(base);
  }, [routedMiner, minerRoute]);

  useEffect(() => {
    function syncRoute() {
      const address = minerAddressFromPath(window.location.pathname);
      setMinerRoute(address);
      setView(address ? "miner" : "overview");
    }
    window.addEventListener("popstate", syncRoute);
    return () => window.removeEventListener("popstate", syncRoute);
  }, []);

  function selectView(nextView) {
    if (window.location.pathname !== "/") window.history.pushState({}, "", "/");
    setMinerRoute("");
    setView(nextView);
  }

  function openMiner(address) {
    const normalized = address.trim().toLowerCase();
    if (!/^[a-f0-9]{64,72}$/.test(normalized)) {
      selectView("miners");
      return;
    }
    const displayAddress = displayMinerAddress(findMinerByAddress(stats?.miners || [], normalized) || normalized);
    window.history.pushState({}, "", `/miner/${displayAddress}`);
    setMinerRoute(displayAddress);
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
        <Brand stats={stats} status={status} />
        <nav className="nav-list">
          {navItems.map((item) => (
            <NavButton key={item.id} item={item} active={view === item.id} onClick={() => selectView(item.id)} />
          ))}
        </nav>
        <MyMiners bookmarks={bookmarkedMiners} activeAddress={minerRoute} onOpen={openMiner} />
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
          <div className="search-box">
            <Search size={17} />
            <input value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={handleSearchKeyDown} placeholder="Search miner address" />
          </div>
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
                <Brand stats={stats} status={status} compact />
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
                onOpen={(address) => {
                  openMiner(address);
                  setMobileNav(false);
                }}
              />
            </div>
          </div>
        )}

        <main className="content">
          {error && <Notice tone="danger" title="API error" body={`${error}. Local dev uses a Vite proxy; deployed apps may need a rewrite if CORS is blocked.`} />}
          {!stats && status !== "error" && <Skeleton />}
          {stats && view === "overview" && <Overview stats={stats} rates={rates} />}
          {stats && view === "miners" && <Miners stats={stats} rates={rates} miners={filteredMiners} onOpen={openMiner} />}
          {stats && view === "miner" && (
            <MinerDetail
              miner={routedMiner}
              address={minerRoute}
              stats={stats}
              rates={rates}
              bookmarked={bookmarkedMiners.includes(displayMinerAddress(routedMiner || minerRoute || ""))}
              onToggleBookmark={toggleBookmark}
              onBack={() => selectView("miners")}
            />
          )}
          {stats && view === "blocks" && <BlocksView stats={stats} />}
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

function MyMiners({ bookmarks, activeAddress, onOpen }) {
  const activeBase = displayMinerAddress(activeAddress);
  return (
    <section className="my-miners">
      <div className="my-miners-title">
        <BookmarkCheck size={15} />
        <span>My Miners</span>
      </div>
      {bookmarks.length ? (
        <div className="my-miners-list">
          {bookmarks.map((address) => (
            <button
              className={`my-miner-button ${activeBase === displayMinerAddress(address) ? "active" : ""}`}
              onClick={() => onOpen(address)}
              key={address}
              title={displayMinerAddress(address)}
            >
              <Star size={13} fill="currentColor" />
              <span>{shortHash(displayMinerAddress(address), 8, 6)}</span>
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

function Overview({ stats, rates }) {
  const luckWindow = stats.recent_blocks?.slice(0, 100) || [];
  const totalPaid = luckWindow.reduce((sum, block) => sum + (block.payouts || []).reduce((inner, payout) => inner + Number(payout.value || 0), 0), 0);
  const effort = currentEffort(stats);
  return (
    <>
      <section className="metric-grid">
        <MetricCard icon={Gauge} label="Pool Hashrate" value={formatLiveHashrate(rates.pool || stats.pool_hashrate)} hint={`${formatNumber(stats.total_score)} shares staked`} tone="green" />
        <MetricCard icon={Activity} label="Network Hashrate" value={formatHashrate(stats.network_hashrate)} hint={`height ${formatNumber(stats.network_height)}`} />
        <MetricCard icon={Users} label="Active Miners" value={formatNumber(stats.active_miners)} hint={`${formatNumber(stats.workers?.length || 0)} workers visible`} tone="amber" />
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
        <BlockList blocks={(stats.recent_blocks || []).slice(0, 5)} stats={stats} totalPaid={totalPaid} compact />
      </Panel>
    </>
  );
}

function Miners({ stats, rates, miners, onOpen }) {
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
                const accepted = Number(miner.accepted || 0);
                const rejected = Number(miner.rejected || 0);
                const total = accepted + rejected;
                const efficiency = total ? (accepted / total) * 100 : 100;
                const weight = Number(stats.total_score) ? (Number(miner.score || 0) / Number(stats.total_score)) * 100 : 0;
                const visibleAddress = displayMinerAddress(miner);
                return (
                  <tr
                    key={miner.address}
                    className="clickable-row"
                    onClick={() => onOpen(visibleAddress)}
                    tabIndex={0}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") onOpen(visibleAddress);
                    }}
                  >
                    <td>
                      <div className="miner-address-cell">
                        <button
                          className="address-link"
                          onClick={(event) => {
                            event.stopPropagation();
                            onOpen(visibleAddress);
                          }}
                        >
                          {shortHash(visibleAddress, 12, 8)}
                        </button>
                      </div>
                    </td>
                    <td>{formatLiveHashrate(rates.miners.get(miner.address))}</td>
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

function MinerDetail({ miner, address, stats, rates, bookmarked, onToggleBookmark, onBack }) {
  const bookmarkAddress = displayMinerAddress(miner || address);
  const bookmarkAction = (
    <button
      className={`star-button ${bookmarked ? "active" : ""}`}
      onClick={() => onToggleBookmark(bookmarkAddress)}
      title={bookmarked ? "Remove from My Miners" : "Add to My Miners"}
      disabled={!bookmarkAddress}
    >
      <Star size={17} fill={bookmarked ? "currentColor" : "none"} />
    </button>
  );

  if (!miner) {
    return (
      <Panel title="Miner" icon={Users} action={<div className="panel-actions">{bookmarkAction}<button className="secondary-button" onClick={onBack}>Back to miners</button></div>}>
        <div className="miner-detail-head">
          <code className="long-code">{displayMinerAddress(address) || "No miner address provided"}</code>
        </div>
        <p className="empty-text">This address has no active shares in the current pool window.</p>
      </Panel>
    );
  }

  const accepted = Number(miner.accepted || 0);
  const rejected = Number(miner.rejected || 0);
  const total = accepted + rejected;
  const efficiency = total ? (accepted / total) * 100 : 100;
  const weight = Number(stats.total_score) ? (Number(miner.score || 0) / Number(stats.total_score)) * 100 : 0;
  const liveHashrate = Number(rates.miners.get(miner.address) || 0);
  const feeMultiplier = Math.max(0, 1 - Number(stats.pool_fee_percent || 0) / 100);
  const recentBlocks = stats.recent_blocks || [];
  const payoutSummary = recentBlocks.reduce(
    (summary, block) => {
      const payout = (block.payouts || [])
        .filter((item) => item.address?.toLowerCase() === miner.address.toLowerCase())
        .reduce((sum, item) => sum + Number(item.value || 0), 0);
      return {
        blocksWon: summary.blocksWon + (payout > 0 ? 1 : 0),
        totalEarned: summary.totalEarned + payout,
      };
    },
    { blocksWon: 0, totalEarned: 0 },
  );
  const recentPayouts = recentBlocks
    .map((block) => ({
      height: block.height,
      timestamp: block.timestamp || block.block_ts,
      hash: block.hash,
      value: (block.payouts || [])
        .filter((item) => item.address?.toLowerCase() === miner.address.toLowerCase())
        .reduce((sum, item) => sum + Number(item.value || 0), 0),
    }))
    .filter((payout) => payout.value > 0)
    .slice(0, 10);
  const estimatedDaily = Number(stats.network_hashrate) > 0 && liveHashrate > 0
    ? (liveHashrate / Number(stats.network_hashrate))
      * Number(stats.block_reward || 0)
      * (86400 / Math.max(1, Number(stats.block_time_secs || 60)))
      * feeMultiplier
    : 0;
  const workers = (stats.workers || []).filter((worker) => worker.address.toLowerCase() === miner.address.toLowerCase());

  return (
    <div className="stack">
      <Panel title="Miner Details" icon={Users} action={<div className="panel-actions">{bookmarkAction}<button className="secondary-button" onClick={onBack}>Back to miners</button></div>}>
        <code className="long-code">{displayMinerAddress(miner)}</code>
      </Panel>
      <section className="metric-grid">
        <MetricCard icon={Gauge} label="Live Hashrate" value={formatLiveHashrate(rates.miners.get(miner.address))} hint="rolling share estimate" tone="green" />
        <MetricCard icon={CheckCircle2} label="Active Shares" value={formatNumber(miner.score)} hint={`${formatNumber(weight, 2)}% of current block`} />
        <MetricCard icon={Blocks} label="Blocks Won" value={formatNumber(payoutSummary.blocksWon)} hint={`of last ${formatNumber(recentBlocks.length)} blocks`} />
        <MetricCard icon={Wallet} label="Total Earned" value={formatGmds(payoutSummary.totalEarned)} hint={`across last ${formatNumber(recentBlocks.length)} blocks`} />
        <MetricCard icon={Gauge} label="Est. Coins / Day" value={liveHashrate > 0 ? formatMds(estimatedDaily) : <InlineSkeleton label="Sampling" />} hint="at current hashrate" tone="green" />
        <MetricCard icon={ShieldCheck} label="Share Efficiency" value={`${formatNumber(efficiency, 1)}%`} hint={`${formatNumber(accepted)} accepted / ${formatNumber(rejected)} rejected`} tone="amber" />
      </section>
      <Panel title="Worker Breakdown" icon={Pickaxe}>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Worker</th>
                <th>Live Hashrate</th>
                <th>Active Shares</th>
                <th>Miner Weight</th>
              </tr>
            </thead>
            <tbody>
              {workers.map((worker) => {
                const workerWeight = Number(miner.score) ? (Number(worker.score || 0) / Number(miner.score)) * 100 : 0;
                return (
                  <tr key={`${worker.address}:${worker.worker}`}>
                    <td>{worker.worker || "unnamed"}</td>
                    <td>{formatLiveHashrate(rates.workers.get(`${worker.address}:${worker.worker}`))}</td>
                    <td>{formatNumber(worker.score)}</td>
                    <td>{formatNumber(workerWeight, 2)}%</td>
                  </tr>
                );
              })}
              {!workers.length && <EmptyRow cols={4} text="No active workers for this miner." />}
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
                  <strong>#{formatNumber(payout.height)}</strong>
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

function BlocksView({ stats }) {
  return (
    <Panel title="Recent Blocks & Payouts" icon={Blocks}>
      <BlockList blocks={stats.recent_blocks || []} stats={stats} />
    </Panel>
  );
}

function Connect() {
  const [platform, setPlatform] = useState("linux");
  const [address, setAddress] = useState("");
  const [worker, setWorker] = useState("rig-1");
  const payoutAddress = address.trim() || "<YOUR_PAYOUT_ADDRESS>";
  const workerName = worker.trim() || "rig-1";
  const download = MINER_DOWNLOADS.find((item) => item.id === platform);
  const linuxCommand = `./midstate-native-cuda-miner \\
  -o ${STRATUM_URL} \\
  -a ${payoutAddress} \\
  -w ${workerName} \\
  --blocks 0 \\
  --threads 128 \\
  --chains-per-thread 0 \\
  --batch 131072 \\
  --max-submit-per-batch 2 \\
  --max-outstanding-shares 32 \\
  --response-timeout-secs 120`;
  const windowsCommand = `.\\midstate-native-cuda-miner.exe \`
  -o ${STRATUM_URL} \`
  -a ${payoutAddress} \`
  -w ${workerName} \`
  --blocks 0 \`
  --threads 128 \`
  --chains-per-thread 0 \`
  --batch 131072 \`
  --max-submit-per-batch 2 \`
  --max-outstanding-shares 32 \`
  --response-timeout-secs 120`;
  const command = platform === "windows" ? windowsCommand : linuxCommand;

  return (
    <div className="stack">
      <Panel title="Connect Miner" icon={Terminal} action={<CopyButton value={command} />}>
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
          <span>Download for {download.label}</span>
        </a>
        <div className="connection-fields">
          <label>
            <span>Stratum endpoint</span>
            <div className="readonly-field">{STRATUM_URL}</div>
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
            <strong>Score-Based PPLNS</strong>
            <span>Each accepted block pays miners by their active share weight for that block.</span>
          </div>
        </div>
        <pre className="command-block">{command}</pre>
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

function BlockList({ blocks, stats, totalPaid, compact = false }) {
  if (!blocks.length) return <p className="empty-text">No blocks found yet. Keep hashing.</p>;
  const effort = currentEffort(stats || {});
  return (
    <div className={compact ? "block-list compact" : "block-list"}>
      {typeof totalPaid === "number" && <div className="block-summary">Recent payout total: {formatMds(totalPaid)}</div>}
      {blocks.map((block) => {
        const paid = (block.payouts || []).reduce((sum, payout) => sum + Number(payout.value || 0), 0);
        const payoutAddressCount = new Set(
          (block.payouts || [])
            .map((payout) => payout.address?.toLowerCase())
            .filter(Boolean),
        ).size;
        const minerCount = Math.max(0, payoutAddressCount - 1);
        const blockScore = Number(block.total_score || block.score || 0);
        const effortPercent = effort.expectedShares > 0 ? (blockScore / effort.expectedShares) * 100 : 0;
        const minerLabel = minerCount === 1 ? "miner" : "miners";
        return (
          <article className="block-row" key={`${block.height}:${block.hash}`}>
            <div className="block-main">
              <span className="height">#{formatNumber(block.height)}</span>
              <span className="block-hash">{shortHash(block.hash, 12, 10)}</span>
            </div>
            <div className="block-meta">
              <span><Clock3 size={14} /> {formatAge(block.timestamp || block.block_ts)}</span>
              <span>{formatMds(paid)} paid</span>
              <span>{formatNumber(minerCount)} {minerLabel}</span>
              <span>{formatNumber(effortPercent, effortPercent < 10 ? 2 : 1)}% effort</span>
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
    setTimeout(() => setDone(false), 1200);
  }
  return (
    <button className="icon-btn" onClick={copy} title={done ? "Copied" : "Copy"}>
      <Copy size={17} />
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
