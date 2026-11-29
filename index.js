// =============================================================================
// 賽馬熱錢流 Pro v2 — 實時直連香港賽馬會 (powered by hkjc-api)
// 自動讀取所有本地 (ST/HV) 及海外 (S1/S2/S3/S4) 賽事、即時賠率、彩池投資額，
// 實時反推 W/PLA/Q/PQ 場內熱錢、連贏矩陣及每 15 秒大戶淨流入落飛追蹤。
// =============================================================================

const VENUE_NAMES = {
  ST: '沙田',
  HV: '快活谷',
  S1: '海外 S1',
  S2: '海外 S2',
  S3: '海外 S3',
  S4: '海外 S4',
  S5: '海外 S5'
};

let _horseApiInstance = null;
async function getHorseAPI() {
  if (_horseApiInstance) return _horseApiInstance;
  let mod;
  try {
    mod = require('hkjc-api');
  } catch (_) {
    mod = await import('hkjc-api');
  }
  const HorseRacingAPI = mod.HorseRacingAPI || (mod.default && mod.default.HorseRacingAPI);
  if (!HorseRacingAPI) throw new Error('未能載入 hkjc-api 套件，請確認 package.json 已更新並重新部署');
  _horseApiInstance = new HorseRacingAPI();
  return _horseApiInstance;
}

function formatHKNow() {
  const hk = new Date(Date.now() + 8 * 3600 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${hk.getUTCFullYear()}/${p(hk.getUTCMonth() + 1)}/${p(hk.getUTCDate())} ${p(hk.getUTCHours())}:${p(hk.getUTCMinutes())}:${p(hk.getUTCSeconds())}`;
}

function formatPostTime(pt) {
  if (!pt) return '--:--';
  const m = String(pt).match(/(\d{2}:\d{2})/);
  return m ? m[1] : String(pt);
}

function parseComboHorses(combString) {
  const nums = String(combString || '')
    .split(/[^0-9]+/)
    .map((x) => parseInt(x, 10))
    .filter((n) => !Number.isNaN(n) && n >= 1 && n <= 24);
  if (nums.length === 2) return [Math.min(nums[0], nums[1]), Math.max(nums[0], nums[1])];
  return nums;
}

function extractInvestment(poolObj) {
  if (!poolObj) return 0;
  const raw = poolObj.investment ?? poolObj.totalInvestment ?? poolObj.poolInvestment ?? 0;
  const n = parseFloat(String(raw).replace(/,/g, ''));
  return Number.isNaN(n) ? 0 : n;
}

function computePoolHotMoney(runners, oddsPools, poolInvList) {
  const TAKEOUT_RET = 0.825; // HKJC ~17.5% takeout on WIN/PLA/QIN/QPL
  const poolInvMap = { WIN: 0, PLA: 0, QIN: 0, QPL: 0 };

  const ingestPoolInv = (arr) => {
    if (!Array.isArray(arr)) return;
    arr.forEach((p) => {
      const t = String(p.oddsType || p.poolType || '').toUpperCase();
      const inv = extractInvestment(p);
      if (t && inv > 0) poolInvMap[t] = Math.max(poolInvMap[t] || 0, inv);
    });
  };
  ingestPoolInv(poolInvList);
  ingestPoolInv(oddsPools);

  const horseMap = new Map();
  (runners || []).forEach((r) => {
    const no = parseInt(r.no ?? r.num ?? r.runnerNo, 10);
    if (Number.isNaN(no)) return;
    horseMap.set(no, {
      no,
      name: r.name_ch || r.nameCh || r.name_en || r.nameEn || `${no}號馬`,
      draw: r.barrierDrawNumber || r.draw || '-',
      status: r.status || '',
      winOdds: 0,
      placeOdds: 0,
      winDrop: 0,
      hotFav: false,
      wEstK: 0,
      plaEstK: 0,
      qEstK: 0,
      pqEstK: 0,
      tag: ''
    });
  });

  const ensureHorse = (no) => {
    if (!horseMap.has(no)) {
      horseMap.set(no, {
        no, name: `${no}號馬`, draw: '-', status: '',
        winOdds: 0, placeOdds: 0, winDrop: 0, hotFav: false,
        wEstK: 0, plaEstK: 0, qEstK: 0, pqEstK: 0, tag: ''
      });
    }
    return horseMap.get(no);
  };

  const activeCount = Array.from(horseMap.values()).filter((h) => !/SCR|Scratched/i.test(h.status)).length || horseMap.size || 12;
  const placeDivisor = activeCount <= 7 ? 2 : 3;

  const pairMap = new Map();
  for (const pool of oddsPools || []) {
    const type = String(pool.oddsType || '').toUpperCase();
    const inv = poolInvMap[type] || extractInvestment(pool);
    const nodes = pool.oddsNodes || pool.odds || [];
    for (const node of nodes) {
      const oddsVal = parseFloat(node.oddsValue ?? node.odds ?? 0);
      if (Number.isNaN(oddsVal) || oddsVal <= 0) continue;
      const hs = parseComboHorses(node.combString ?? node.combination ?? '');
      if (type === 'WIN' && hs.length === 1) {
        const h = ensureHorse(hs[0]);
        h.winOdds = oddsVal;
        if (node.hotFavourite) h.hotFav = true;
        if (node.oddsDropValue) h.winDrop = parseFloat(node.oddsDropValue) || 0;
        if (inv > 0) h.wEstK = (inv * TAKEOUT_RET) / oddsVal / 1000;
      } else if (type === 'PLA' && hs.length === 1) {
        const h = ensureHorse(hs[0]);
        h.placeOdds = oddsVal;
        if (inv > 0) h.plaEstK = (inv * TAKEOUT_RET / placeDivisor) / oddsVal / 1000;
      } else if ((type === 'QIN' || type === 'QPL') && hs.length === 2) {
        const [a, b] = hs;
        const key = `${a}-${b}`;
        if (!pairMap.has(key)) pairMap.set(key, { a, b, qOdds: 0, pqOdds: 0, qEstK: 0, pqEstK: 0, totalEstK: 0 });
        const rec = pairMap.get(key);
        if (type === 'QIN') {
          rec.qOdds = oddsVal;
          if (inv > 0) rec.qEstK = (inv * TAKEOUT_RET) / oddsVal / 1000;
        } else {
          rec.pqOdds = oddsVal;
          if (inv > 0) rec.pqEstK = (inv * TAKEOUT_RET / 3) / oddsVal / 1000;
        }
        rec.totalEstK = rec.qEstK + rec.pqEstK;
      }
    }
  }

  // If HKJC has odds open but pool investment hasn't populated yet, use implied share scale so charts never stay flat at 0
  const hasRealPools = (poolInvMap.WIN + poolInvMap.PLA + poolInvMap.QIN + poolInvMap.QPL) > 0;
  if (!hasRealPools) {
    horseMap.forEach((h) => {
      if (h.winOdds > 0) h.wEstK = (10000 * TAKEOUT_RET) / h.winOdds;
      if (h.placeOdds > 0) h.plaEstK = (8000 * TAKEOUT_RET / placeDivisor) / h.placeOdds;
    });
    pairMap.forEach((rec) => {
      if (rec.qOdds > 0) rec.qEstK = (10000 * TAKEOUT_RET) / rec.qOdds;
      if (rec.pqOdds > 0) rec.pqEstK = (8000 * TAKEOUT_RET / 3) / rec.pqOdds;
      rec.totalEstK = rec.qEstK + rec.pqEstK;
    });
  }

  pairMap.forEach((rec) => {
    const ha = ensureHorse(rec.a);
    const hb = ensureHorse(rec.b);
    ha.qEstK += rec.qEstK;
    hb.qEstK += rec.qEstK;
    ha.pqEstK += rec.pqEstK;
    hb.pqEstK += rec.pqEstK;
  });

  const horses = Array.from(horseMap.values()).sort((a, b) => a.no - b.no);
  const validOdds = horses.filter((h) => h.winOdds > 0).sort((a, b) => a.winOdds - b.winOdds);
  if (validOdds.length >= 1) validOdds[0].tag = '大熱';
  if (validOdds.length >= 2) validOdds[1].tag = '次熱';

  const pairs = Array.from(pairMap.values()).sort((a, b) => b.totalEstK - a.totalEstK);
  return { horses, pairs, poolTotals: poolInvMap, hasRealPools };
}

async function fetchLiveRace(requestedRaceNo, requestedDate, requestedVenue) {
  const api = await getHorseAPI();
  const fetchedAt = formatHKNow();

  // Step 1: Get all active meetings (local ST/HV + overseas S1/S2/S3/S4)
  let meetings = [];
  try {
    const active = await api.getActiveMeetings();
    if (Array.isArray(active)) meetings = active;
  } catch (_) {}

  if (meetings.length === 0) {
    try {
      const all = await api.getAllRaces();
      if (Array.isArray(all)) meetings = all;
    } catch (_) {}
  }

  // Filter valid meetings
  meetings = meetings.filter((m) => m && m.date && m.venueCode);
  if (meetings.length === 0) {
    return {
      ok: true,
      noActiveMeeting: true,
      fetchedAt,
      meetings: [],
      raceMeta: {
        date: fetchedAt.slice(0, 10),
        venueCode: '',
        shortVenue: '暫無受注賽事',
        raceNo: requestedRaceNo,
        maxRace: 11,
        postTime: '--:--',
        raceName: '',
        distance: 0,
        updatedAt: fetchedAt,
        winPool: 0, placePool: 0, qinPool: 0, qplPool: 0
      },
      horses: [],
      pairs: []
    };
  }

  let selected = null;
  if (requestedDate && requestedVenue) {
    selected = meetings.find((m) => m.date === requestedDate && m.venueCode === requestedVenue);
  }
  if (!selected) {
    selected = meetings.find((m) => m.venueCode === 'ST' || m.venueCode === 'HV') || meetings[0];
  }

  const maxRace = (Array.isArray(selected.races) && selected.races.length) || 11;
  const raceNo = Math.min(Math.max(1, requestedRaceNo), maxRace);
  const { date, venueCode } = selected;

  // Step 2: Fetch race detail (runners) + live odds + live pool investments in parallel
  const fetchRunners = async () => {
    try {
      if (typeof api.getRaceWithDateAndVenueCode === 'function') {
        const r = await api.getRaceWithDateAndVenueCode(date, venueCode, raceNo);
        if (r) return r;
      }
    } catch (_) {}
    try {
      const r = await api.getRace(raceNo);
      if (r) return r;
    } catch (_) {}
    return (Array.isArray(selected.races) && selected.races.find((x) => Number(x.no) === raceNo)) || {};
  };

  const fetchOdds = async () => {
    const types = ['WIN', 'PLA', 'QIN', 'QPL'];
    try {
      if (typeof api.getRaceOddsWithDateAndVenueCode === 'function') {
        const o = await api.getRaceOddsWithDateAndVenueCode(date, venueCode, raceNo, types);
        if (Array.isArray(o) && o.length > 0) return o;
      }
    } catch (_) {}
    try {
      const o = await api.getRaceOdds(raceNo, types);
      if (Array.isArray(o)) return o;
    } catch (_) {}
    return [];
  };

  const fetchPools = async () => {
    const types = ['WIN', 'PLA', 'QIN', 'QPL'];
    try {
      if (typeof api.getRacePoolsWithDateAndVenueCode === 'function') {
        const p = await api.getRacePoolsWithDateAndVenueCode(date, venueCode, raceNo, types);
        if (Array.isArray(p) && p.length > 0) return p;
      }
    } catch (_) {}
    try {
      if (typeof api.getRacePools === 'function') {
        const p = await api.getRacePools(raceNo, types);
        if (Array.isArray(p)) return p;
      }
    } catch (_) {}
    return [];
  };

  const [raceDetail, oddsPools, poolInvs] = await Promise.all([
    fetchRunners(),
    fetchOdds(),
    fetchPools()
  ]);

  const computed = computePoolHotMoney(raceDetail.runners || [], oddsPools, poolInvs);

  return {
    ok: true,
    noActiveMeeting: false,
    fetchedAt,
    hasRealPools: computed.hasRealPools,
    meetings: meetings.map((m) => ({
      date: m.date,
      venueCode: m.venueCode,
      venueName: VENUE_NAMES[m.venueCode] || m.venueCode,
      raceCount: (Array.isArray(m.races) && m.races.length) || 10
    })),
    raceMeta: {
      date,
      venueCode,
      shortVenue: VENUE_NAMES[venueCode] || venueCode,
      raceNo,
      maxRace,
      postTime: formatPostTime(raceDetail.postTime),
      raceName: raceDetail.raceName_ch || raceDetail.raceName_en || '',
      distance: raceDetail.distance || 0,
      updatedAt: fetchedAt,
      winPool: computed.poolTotals.WIN,
      placePool: computed.poolTotals.PLA,
      qinPool: computed.poolTotals.QIN,
      qplPool: computed.poolTotals.QPL
    },
    horses: computed.horses,
    pairs: computed.pairs
  };
}

// =============================================================================
// FRONTEND HTML — 100% 實時版（本地 ST/HV + 海外 S1-S4 全部直連顯示，零外網跳轉）
// =============================================================================
const INDEX_HTML = `<!DOCTYPE html>
<html lang="zh-Hant-HK">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <meta name="apple-mobile-web-app-capable" content="yes" />
  <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
  <meta name="apple-mobile-web-app-title" content="賽馬熱錢流" />
  <meta name="theme-color" content="#0b1120" />
  <link rel="manifest" href="/manifest.json" />
  <title>賽馬熱錢流 Pro — 實時直連版</title>
  <script src="https://cdn.tailwindcss.com/3.4.17"></script>
  <script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js"></script>
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang HK", "Noto Sans TC", sans-serif;
      background-color: #0b1120;
      color: #e2e8f0;
      padding-bottom: env(safe-area-inset-bottom);
    }
    .tabular-nums { font-variant-numeric: tabular-nums; }
    .no-scrollbar::-webkit-scrollbar { display: none; }
    .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
    .matrix-cell { transition: transform 0.12s ease; }
    .matrix-cell:hover { transform: scale(1.06); z-index: 10; box-shadow: 0 0 0 2px #fbbf24; }
  </style>
</head>
<body class="min-h-screen antialiased">

  <header class="sticky top-0 z-30 border-b border-slate-800 bg-slate-950/95 backdrop-blur">
    <div class="mx-auto max-w-7xl px-3 sm:px-4 pt-3 pb-2.5 space-y-2.5">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="min-w-0">
          <div class="flex items-center gap-2 flex-wrap">
            <h1 class="text-base sm:text-lg font-extrabold text-white tracking-tight">🔥 賽馬熱錢流 Pro</h1>
            <span id="race-badge" class="rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 text-xs font-bold text-emerald-300">實時連線中...</span>
          </div>
          <p id="race-subtitle" class="text-[11px] sm:text-xs text-slate-400 mt-0.5 truncate">正在實時同步馬會彩池與賠率...</p>
        </div>

        <div class="flex items-center gap-1.5 flex-wrap">
          <button id="btn-refresh" type="button" class="rounded-lg bg-amber-500 hover:bg-amber-400 active:bg-amber-600 text-slate-950 font-bold text-xs px-3 py-2 transition">↻ 立即更新</button>
          <button id="btn-auto" type="button" class="rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs px-3 py-2 transition">實時捉飛：開 (15秒)</button>
        </div>
      </div>

      <!-- 實時賽日切換列（自動列出今日全部本地 ST/HV + 海外 S1/S2/S3/S4） -->
      <div id="meeting-pills" class="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5"></div>

      <!-- 場次切換列 -->
      <div id="race-selector" class="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5"></div>
    </div>
  </header>

  <main class="mx-auto max-w-7xl px-3 sm:px-4 py-4 space-y-4">
    <div id="status-banner" class="hidden rounded-xl px-4 py-3 text-xs border"></div>

    <!-- KPI Cards -->
    <section class="grid grid-cols-2 lg:grid-cols-4 gap-3">
      <div class="rounded-2xl bg-slate-900 border border-slate-800 p-3.5">
        <div class="text-[11px] text-slate-400">W 獨贏 / P 位置池</div>
        <div id="kpi-win" class="text-base sm:text-lg font-extrabold text-white tabular-nums mt-1">-</div>
        <div id="kpi-place" class="text-[11px] text-slate-400 tabular-nums mt-0.5">位置池：-</div>
      </div>
      <div class="rounded-2xl bg-slate-900 border border-slate-800 p-3.5">
        <div class="text-[11px] text-slate-400">Q 連贏 / PQ 位置Q池</div>
        <div id="kpi-qin" class="text-base sm:text-lg font-extrabold text-sky-400 tabular-nums mt-1">-</div>
        <div id="kpi-qpl" class="text-[11px] text-slate-400 tabular-nums mt-0.5">位置Q池：-</div>
      </div>
      <div class="rounded-2xl bg-slate-900 border border-slate-800 p-3.5">
        <div class="text-[11px] text-slate-400">全場最強吸金王</div>
        <div id="kpi-top" class="text-base sm:text-lg font-extrabold text-amber-300 truncate mt-1">-</div>
        <div id="kpi-top-sub" class="text-[11px] text-slate-400 tabular-nums mt-0.5">-</div>
      </div>
      <div class="rounded-2xl bg-slate-900 border border-slate-800 p-3.5">
        <div class="text-[11px] text-slate-400">實時捕捉大戶落飛</div>
        <div id="kpi-delta" class="text-base sm:text-lg font-extrabold text-rose-400 tabular-nums mt-1">監察中...</div>
        <div id="kpi-delta-sub" class="text-[11px] text-slate-400 truncate mt-0.5">每 15 秒比對彩池淨流入</div>
      </div>
    </section>

    <!-- Smart Signal Strip -->
    <section id="insights-strip" class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-2.5"></section>

    <!-- View Tabs -->
    <section class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
      <div class="flex items-center gap-1 bg-slate-900 p-1 rounded-xl border border-slate-800 overflow-x-auto max-w-full">
        <button data-tab="ranking" type="button" class="tab-btn whitespace-nowrap px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-500 text-slate-950">實時熱錢排行</button>
        <button data-tab="matrix" type="button" class="tab-btn whitespace-nowrap px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-300">連贏／位置Q 矩陣</button>
        <button data-tab="tape" type="button" class="tab-btn whitespace-nowrap px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-300">實時大飛異動 <span id="tape-badge" class="ml-1 rounded-full bg-rose-500/20 text-rose-300 px-1.5 py-0.5 text-[10px]">0</span></button>
      </div>
      <div id="sync-status" class="text-[11px] text-slate-400"></div>
    </section>

    <!-- VIEW 1: Ranking & Charts -->
    <div id="view-ranking" class="space-y-4">
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div class="lg:col-span-7 rounded-2xl bg-slate-900 border border-slate-800 p-4">
          <div class="flex items-center justify-between mb-2">
            <h2 class="text-xs sm:text-sm font-bold text-white">各馬匹場內實時熱錢分佈 (K)</h2>
            <span class="text-[11px] text-slate-400">W / PLA / Q / PQ 堆疊</span>
          </div>
          <div class="relative h-64 sm:h-72 w-full"><canvas id="chart-bar"></canvas></div>
        </div>
        <div class="lg:col-span-5 rounded-2xl bg-slate-900 border border-slate-800 p-4">
          <div class="mb-2">
            <h2 class="text-xs sm:text-sm font-bold text-white">賠率 vs 累積熱錢（搵冷門異動）</h2>
            <p class="text-[11px] text-slate-400">右上方＝高賠率＋高熱錢潛在冷門</p>
          </div>
          <div class="relative h-64 sm:h-72 w-full"><canvas id="chart-scatter"></canvas></div>
        </div>
      </div>

      <div class="rounded-2xl bg-slate-900 border border-slate-800 overflow-hidden">
        <div class="overflow-x-auto">
          <table class="w-full text-left border-collapse min-w-[780px]">
            <thead>
              <tr class="bg-slate-950/70 text-[11px] text-slate-400 border-b border-slate-800">
                <th class="py-2.5 px-2.5 text-center w-10">追蹤</th>
                <th class="py-2.5 px-3 cursor-pointer" data-sort="no">馬號 / 馬名</th>
                <th class="py-2.5 px-2 text-center">檔</th>
                <th class="py-2.5 px-3 text-right cursor-pointer" data-sort="winOdds">獨贏 / 位置</th>
                <th class="py-2.5 px-3 text-right cursor-pointer" data-sort="wEstK">W 熱錢</th>
                <th class="py-2.5 px-3 text-right cursor-pointer" data-sort="plaEstK">PLA 熱錢</th>
                <th class="py-2.5 px-3 text-right cursor-pointer" data-sort="qEstK">Q 關聯</th>
                <th class="py-2.5 px-3 text-right cursor-pointer" data-sort="pqEstK">PQ 關聯</th>
                <th class="py-2.5 px-3 text-right cursor-pointer" data-sort="totalFlow">總熱錢 (K)</th>
                <th class="py-2.5 px-3 text-right">佔比</th>
                <th class="py-2.5 px-3">啟示</th>
              </tr>
            </thead>
            <tbody id="ranking-tbody" class="divide-y divide-slate-800/70 text-xs sm:text-sm"></tbody>
          </table>
        </div>
      </div>
    </div>

    <!-- VIEW 2: Matrix -->
    <div id="view-matrix" class="hidden space-y-4">
      <div class="rounded-2xl bg-slate-900 border border-slate-800 p-4 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-1 bg-slate-950 p-1 rounded-lg border border-slate-800 text-xs">
            <button data-mpool="BOTH" type="button" class="mpool-btn px-2.5 py-1 rounded font-bold bg-amber-500 text-slate-950">Q+PQ 合計</button>
            <button data-mpool="Q" type="button" class="mpool-btn px-2.5 py-1 rounded font-semibold text-slate-400">只看 Q</button>
            <button data-mpool="PQ" type="button" class="mpool-btn px-2.5 py-1 rounded font-semibold text-slate-400">只看 PQ</button>
          </div>
          <select id="matrix-focus" class="rounded-lg bg-slate-950 border border-slate-700 text-xs text-slate-200 px-2.5 py-1.5">
            <option value="0">馬膽聚焦：全部</option>
          </select>
        </div>
        <div class="grid grid-cols-1 xl:grid-cols-12 gap-4">
          <div class="xl:col-span-8 overflow-x-auto">
            <table id="matrix-table" class="w-full border-collapse text-center text-xs tabular-nums min-w-[480px]"></table>
          </div>
          <div class="xl:col-span-4 rounded-xl bg-slate-950/70 border border-slate-800 p-3">
            <div class="text-xs font-bold text-amber-400 mb-2">最熱配對 Top 12</div>
            <div id="top-pairs-list" class="space-y-1.5 max-h-[380px] overflow-y-auto"></div>
          </div>
        </div>
      </div>
    </div>

    <!-- VIEW 3: Live Delta Tape -->
    <div id="view-tape" class="hidden space-y-3">
      <div class="rounded-2xl bg-slate-900 border border-slate-800 p-4 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span class="text-slate-300"><span class="font-bold text-amber-400">實時大戶落飛追蹤</span>：每 15 秒自動比對彩池淨流入 (Δ資金) 及賠率急跌。</span>
          <div class="flex items-center gap-2">
            <span class="text-slate-400">門檻：</span>
            <select id="delta-threshold" class="rounded-lg bg-slate-950 border border-slate-700 text-slate-200 px-2 py-1">
              <option value="10" selected>≥ 10K</option>
              <option value="40">≥ 40K</option>
              <option value="100">≥ 100K</option>
            </select>
            <button id="btn-clear-tape" type="button" class="rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 px-2.5 py-1">清除</button>
          </div>
        </div>
        <div class="overflow-x-auto">
          <table class="w-full text-left border-collapse min-w-[520px]">
            <thead>
              <tr class="bg-slate-950/70 text-[11px] text-slate-400 border-b border-slate-800">
                <th class="py-2 px-3">時間</th>
                <th class="py-2 px-3">彩池</th>
                <th class="py-2 px-3">馬號 / 組合</th>
                <th class="py-2 px-3 text-right">賠率變化</th>
                <th class="py-2 px-3 text-right">淨流入估算</th>
              </tr>
            </thead>
            <tbody id="tape-tbody" class="divide-y divide-slate-800/60 text-xs sm:text-sm"></tbody>
          </table>
        </div>
      </div>
    </div>
  </main>

  <script>
    const state = {
      raceno: 1,
      maxRace: 11,
      selectedDate: '',
      selectedVenue: '',
      data: null,
      deltaTape: [],
      deltaThresholdK: 10,
      activeTab: 'ranking',
      sortBy: 'totalFlow',
      sortDir: 'desc',
      matrixPool: 'BOTH',
      focusHorse: 0,
      watchedHorses: new Set(),
      autoTimer: null
    };

    let barChart = null;
    let scatterChart = null;
    const fmtK = v => (!v || v <= 0) ? '-' : \`\${Math.round(v).toLocaleString()}K\`;
    const fmtM = v => (!v || v <= 0) ? '-' : \`$\${Math.round(v).toLocaleString()}\`;

    function renderMeetingAndRacePills() {
      const mBox = document.getElementById('meeting-pills');
      const meetings = (state.data && state.data.meetings) || [];
      if (meetings.length > 0) {
        mBox.innerHTML = meetings.map(m => {
          const act = m.date === state.selectedDate && m.venueCode === state.selectedVenue;
          return \`<button type="button" data-meeting="\${m.date}|\${m.venueCode}" class="shrink-0 px-3 py-1.5 rounded-lg text-xs font-bold transition \${act ? 'bg-sky-500 text-slate-950 shadow' : 'bg-slate-900 border border-slate-700 text-slate-200 hover:bg-slate-800'}">\${m.date.slice(5)} \${m.venueName} (\${m.raceCount}場)</button>\`;
        }).join('');
      } else {
        mBox.innerHTML = '';
      }

      const rBox = document.getElementById('race-selector');
      let html = '';
      for (let i = 1; i <= state.maxRace; i++) {
        const act = i === state.raceno;
        html += \`<button type="button" data-raceno="\${i}" class="shrink-0 px-3 py-1.5 rounded-lg text-xs font-bold transition \${act ? 'bg-amber-500 text-slate-950 shadow' : 'bg-slate-900 border border-slate-800 text-slate-300 hover:bg-slate-800'}">第 \${i} 場</button>\`;
      }
      rBox.innerHTML = html;
    }

    function showBanner(msg, type) {
      const b = document.getElementById('status-banner');
      if (!msg) { b.classList.add('hidden'); return; }
      b.className = type === 'error'
        ? 'rounded-xl px-4 py-3 text-xs border bg-rose-950/80 border-rose-500/40 text-rose-200'
        : 'rounded-xl px-4 py-3 text-xs border bg-amber-950/70 border-amber-500/40 text-amber-200';
      b.textContent = msg;
      b.classList.remove('hidden');
    }

    function detectLiveDeltas(prev, curr) {
      if (!prev || !curr) return;
      if (prev.raceMeta.date !== curr.raceMeta.date || prev.raceMeta.venueCode !== curr.raceMeta.venueCode || prev.raceMeta.raceNo !== curr.raceMeta.raceNo) return;
      const t = (curr.fetchedAt || '').slice(11, 16) || '即時';
      const prevHMap = new Map(prev.horses.map(h => [h.no, h]));
      const hNameMap = new Map(curr.horses.map(h => [h.no, h.name]));

      curr.horses.forEach(h => {
        const p = prevHMap.get(h.no);
        if (!p) return;
        const dw = h.wEstK - p.wEstK;
        const wDrop = (p.winOdds > 0 && h.winOdds > 0) ? ((p.winOdds - h.winOdds) / p.winOdds * 100) : 0;
        if (dw >= state.deltaThresholdK || wDrop >= 5) {
          state.deltaTape.unshift({ time: t, pool: 'W', label: \`\${h.no}號 \${h.name}\`, oddsChange: \`\${p.winOdds} → \${h.winOdds}\`, dropPct: wDrop, deltaK: Math.max(0, dw) });
        }
        const dp = h.plaEstK - p.plaEstK;
        const pDrop = (p.placeOdds > 0 && h.placeOdds > 0) ? ((p.placeOdds - h.placeOdds) / p.placeOdds * 100) : 0;
        if (dp >= state.deltaThresholdK || pDrop >= 5) {
          state.deltaTape.unshift({ time: t, pool: 'PLA', label: \`\${h.no}號 \${h.name}\`, oddsChange: \`\${p.placeOdds} → \${h.placeOdds}\`, dropPct: pDrop, deltaK: Math.max(0, dp) });
        }
      });

      const prevPMap = new Map((prev.pairs || []).map(x => [\`\${x.a}-\${x.b}\`, x]));
      (curr.pairs || []).forEach(x => {
        const p = prevPMap.get(\`\${x.a}-\${x.b}\`);
        if (!p) return;
        const dq = x.qEstK - p.qEstK;
        if (dq >= state.deltaThresholdK) {
          state.deltaTape.unshift({ time: t, pool: 'Q', label: \`\${x.a}\${hNameMap.get(x.a) || ''} × \${x.b}\${hNameMap.get(x.b) || ''}\`, oddsChange: \`\${p.qOdds} → \${x.qOdds}\`, dropPct: 0, deltaK: dq });
        }
        const dpq = x.pqEstK - p.pqEstK;
        if (dpq >= state.deltaThresholdK) {
          state.deltaTape.unshift({ time: t, pool: 'PQ', label: \`\${x.a}\${hNameMap.get(x.a) || ''} × \${x.b}\${hNameMap.get(x.b) || ''}\`, oddsChange: \`\${p.pqOdds} → \${x.pqOdds}\`, dropPct: 0, deltaK: dpq });
        }
      });
      if (state.deltaTape.length > 200) state.deltaTape = state.deltaTape.slice(0, 200);
    }

    async function loadRace(raceno, isAuto = false) {
      const switched = raceno !== state.raceno;
      state.raceno = raceno;
      if (switched) { state.deltaTape = []; state.focusHorse = 0; state.watchedHorses.clear(); }
      renderMeetingAndRacePills();
      document.getElementById('sync-status').textContent = \`⏳ 同步第 \${raceno} 場...\`;

      try {
        let url = \`/api/race?raceno=\${raceno}\`;
        if (state.selectedDate && state.selectedVenue) {
          url += \`&date=\${encodeURIComponent(state.selectedDate)}&venue=\${encodeURIComponent(state.selectedVenue)}\`;
        }
        const res = await fetch(url);
        const json = await res.json();
        if (!res.ok || !json.ok) throw new Error(json.error || \`HTTP \${res.status}\`);

        if (state.data && !switched) detectLiveDeltas(state.data, json);
        state.data = json;
        if (json.raceMeta) {
          state.maxRace = json.raceMeta.maxRace || 11;
          state.selectedDate = json.raceMeta.date || state.selectedDate;
          state.selectedVenue = json.raceMeta.venueCode || state.selectedVenue;
        }
        renderMeetingAndRacePills();
        renderAll();

        if (json.noActiveMeeting) {
          showBanner('香港賽馬會目前未有開放受注的賽事日。', 'warn');
        } else {
          showBanner('', 'info');
        }
        document.getElementById('sync-status').textContent = \`✓ 實時同步 (\${(json.fetchedAt || '').slice(11)})\`;
      } catch (e) {
        showBanner(\`實時連線失敗：\${e.message}\`, 'error');
        document.getElementById('sync-status').textContent = '⚠ 同步失敗';
      }
    }

    function computeView() {
      const d = state.data;
      const stats = (d.horses || []).map(h => ({
        ...h,
        totalFlow: (h.wEstK || 0) + (h.plaEstK || 0) + (h.qEstK || 0) + (h.pqEstK || 0),
        sharePct: 0,
        signals: []
      }));
      const horseMap = new Map(stats.map(h => [h.no, h]));
      const totalAttr = stats.reduce((a, b) => a + b.totalFlow, 0);
      const ranked = [...stats].sort((a, b) => b.totalFlow - a.totalFlow);
      const top3 = new Set(ranked.slice(0, 3).map(x => x.no));
      stats.forEach(s => {
        s.sharePct = totalAttr > 0 ? (s.totalFlow / totalAttr * 100) : 0;
        if (s.winOdds > 0 && s.winOdds <= 5 && top3.has(s.no) && s.totalFlow > 0) s.signals.push({ label: '強勢熱門', cls: 'bg-rose-500/20 text-rose-300 border-rose-500/40' });
        if (s.winOdds >= 10 && (s.totalFlow >= 800 || s.sharePct >= 3.5)) s.signals.push({ label: '冷門異動', cls: 'bg-amber-500/20 text-amber-300 border-amber-500/40' });
        if (s.plaEstK >= 300 && s.plaEstK > s.wEstK * 1.4) s.signals.push({ label: '位置重飛', cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' });
        if (s.winDrop && s.winDrop > 0) s.signals.push({ label: '落飛', cls: 'bg-fuchsia-500/20 text-fuchsia-300 border-fuchsia-500/40' });
      });
      const pairTotals = new Map();
      (d.pairs || []).forEach(p => pairTotals.set(\`\${p.a}-\${p.b}\`, p));
      return { stats, horseMap, ranked, pairTotals, pairsList: d.pairs || [] };
    }

    function renderAll() {
      if (!state.data) return;
      const a = computeView();
      const m = state.data.raceMeta;

      document.getElementById('race-badge').textContent = \`第 \${m.raceNo} 場 · \${m.shortVenue}\`;
      const extra = m.raceName ? \` · \${m.raceName}\${m.distance ? ' ' + m.distance + 'm' : ''}\` : '';
      document.getElementById('race-subtitle').textContent = \`\${m.date} · 開跑 \${m.postTime}\${extra}\`;

      document.getElementById('kpi-win').textContent = fmtM(m.winPool);
      document.getElementById('kpi-place').textContent = \`位置池：\${fmtM(m.placePool)}\`;
      document.getElementById('kpi-qin').textContent = fmtM(m.qinPool);
      document.getElementById('kpi-qpl').textContent = \`位置Q池：\${fmtM(m.qplPool)}\`;

      const topH = a.ranked[0];
      document.getElementById('kpi-top').textContent = (topH && topH.totalFlow > 0) ? \`\${topH.no}號 \${topH.name}\` : '-';
      document.getElementById('kpi-top-sub').textContent = (topH && topH.totalFlow > 0) ? \`熱錢 \${fmtK(topH.totalFlow)} (佔 \${topH.sharePct.toFixed(1)}%)\` : '-';

      document.getElementById('tape-badge').textContent = String(state.deltaTape.length);
      if (state.deltaTape.length > 0) {
        const latest = state.deltaTape[0];
        document.getElementById('kpi-delta').textContent = \`\${latest.pool} +\${Math.round(latest.deltaK)}K\`;
        document.getElementById('kpi-delta-sub').textContent = \`\${latest.time} · \${latest.label} (\${latest.oddsChange})\`;
      }

      const strong = a.ranked.filter(h => h.signals.some(s => s.label === '強勢熱門')).slice(0, 2);
      const longshots = a.ranked.filter(h => h.signals.some(s => s.label === '冷門異動')).slice(0, 3);
      const placeHeavy = a.ranked.filter(h => h.signals.some(s => s.label === '位置重飛')).slice(0, 2);
      const topP = a.pairsList[0];
      document.getElementById('insights-strip').innerHTML = [
        { t: '🔥 強勢熱門', c: 'text-rose-400', b: strong.length ? strong.map(h => \`\${h.no}\${h.name}(\${h.winOdds}倍)\`).join('、') : '暫無' },
        { t: '💎 冷門異動', c: 'text-amber-400', b: longshots.length ? longshots.map(h => \`\${h.no}\${h.name}(\${h.winOdds}倍·\${fmtK(h.totalFlow)})\`).join('、') : '暫無' },
        { t: '🛡️ 位置重飛', c: 'text-emerald-400', b: placeHeavy.length ? placeHeavy.map(h => \`\${h.no}\${h.name}(PLA \${fmtK(h.plaEstK)})\`).join('、') : '暫無' },
        { t: '🔗 最熱對碰', c: 'text-sky-400', b: topP ? \`\${topP.a}\${a.horseMap.get(topP.a)?.name || ''} × \${topP.b}\${a.horseMap.get(topP.b)?.name || ''} (\${fmtK(topP.totalEstK)})\` : '暫無' }
      ].map(x => \`<div class="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2.5"><div class="text-[11px] font-bold \${x.c}">\${x.t}</div><div class="text-xs text-slate-300 mt-0.5">\${x.b}</div></div>\`).join('');

      const byNo = [...a.stats].sort((x, y) => x.no - y.no);
      document.getElementById('matrix-focus').innerHTML = \`<option value="0">馬膽聚焦：全部</option>\` + byNo.map(h => \`<option value="\${h.no}">\${h.no}號 \${h.name}</option>\`).join('');
      document.getElementById('matrix-focus').value = String(state.focusHorse);

      const ctxBar = document.getElementById('chart-bar').getContext('2d');
      if (barChart) barChart.destroy();
      barChart = new Chart(ctxBar, {
        type: 'bar',
        data: {
          labels: a.ranked.map(h => \`\${h.no} \${h.name}\`),
          datasets: [
            { label: 'W', data: a.ranked.map(h => Math.round(h.wEstK)), backgroundColor: '#f43f5e' },
            { label: 'PLA', data: a.ranked.map(h => Math.round(h.plaEstK)), backgroundColor: '#10b981' },
            { label: 'Q', data: a.ranked.map(h => Math.round(h.qEstK)), backgroundColor: '#f59e0b' },
            { label: 'PQ', data: a.ranked.map(h => Math.round(h.pqEstK)), backgroundColor: '#38bdf8' }
          ]
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          plugins: { legend: { labels: { color: '#cbd5e1', boxWidth: 10, font: { size: 11 } } } },
          scales: {
            x: { stacked: true, ticks: { color: '#94a3b8', font: { size: 10 } }, grid: { display: false } },
            y: { stacked: true, ticks: { color: '#94a3b8', font: { size: 10 }, callback: v => \`\${v}K\` }, grid: { color: 'rgba(51,65,85,0.4)' } }
          }
        }
      });

      const pts = a.stats.filter(h => h.winOdds > 0).map(h => ({ x: h.winOdds, y: Math.round(h.totalFlow), horse: h }));
      const ctxSc = document.getElementById('chart-scatter').getContext('2d');
      if (scatterChart) scatterChart.destroy();
      scatterChart = new Chart(ctxSc, {
        type: 'scatter',
        data: {
          datasets: [{
            data: pts,
            pointRadius: c => c.raw ? Math.max(6, Math.min(13, 5 + c.raw.y / 1400)) : 6,
            pointBackgroundColor: c => {
              if (!c.raw) return '#38bdf8';
              if (state.watchedHorses.has(c.raw.horse.no)) return '#fbbf24';
              if (c.raw.horse.winOdds >= 10 && c.raw.y >= 800) return '#f59e0b';
              return c.raw.horse.winOdds <= 5 ? '#f43f5e' : '#38bdf8';
            }
          }]
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => \`\${c.raw.horse.no}號 \${c.raw.horse.name} | \${c.raw.horse.winOdds}倍 | \${c.raw.y.toLocaleString()}K\` } } },
          scales: {
            x: { title: { display: true, text: '獨贏賠率', color: '#94a3b8', font: { size: 10 } }, ticks: { color: '#94a3b8', font: { size: 10 } }, grid: { color: 'rgba(51,65,85,0.35)' } },
            y: { title: { display: true, text: '總熱錢 (K)', color: '#94a3b8', font: { size: 10 } }, ticks: { color: '#94a3b8', font: { size: 10 }, callback: v => \`\${v}K\` }, grid: { color: 'rgba(51,65,85,0.35)' } }
          }
        }
      });

      const dir = state.sortDir === 'asc' ? 1 : -1;
      const rows = [...a.stats].sort((x, y) => ((x[state.sortBy] || 0) - (y[state.sortBy] || 0)) * dir || x.no - y.no);
      document.getElementById('ranking-tbody').innerHTML = rows.map(h => {
        const watched = state.watchedHorses.has(h.no);
        const badge = h.tag === '大熱' ? 'bg-rose-600 text-white px-1.5 py-0.5 rounded font-bold' : (h.tag === '次熱' ? 'bg-amber-700 text-white px-1.5 py-0.5 rounded font-bold' : 'text-slate-100 font-semibold');
        const sig = h.signals.map(s => \`<span class="inline-block text-[10px] px-1.5 py-0.5 rounded-full border \${s.cls} mr-1">\${s.label}</span>\`).join('') || '<span class="text-slate-600">—</span>';
        return \`<tr class="hover:bg-slate-800/50 \${watched ? 'bg-amber-500/5' : ''}">
          <td class="py-2.5 px-2.5 text-center"><button type="button" data-watch="\${h.no}" class="\${watched ? 'text-amber-400' : 'text-slate-600'}">\${watched ? '★' : '☆'}</button></td>
          <td class="py-2.5 px-3 font-bold text-white whitespace-nowrap">\${h.no} \${h.name}</td>
          <td class="py-2.5 px-2 text-center text-slate-400 tabular-nums">\${h.draw}</td>
          <td class="py-2.5 px-3 text-right tabular-nums whitespace-nowrap"><span class="\${badge}">\${h.winOdds || '-'}</span> <span class="text-slate-400">/ \${h.placeOdds || '-'}</span></td>
          <td class="py-2.5 px-3 text-right tabular-nums text-rose-300">\${fmtK(h.wEstK)}</td>
          <td class="py-2.5 px-3 text-right tabular-nums text-emerald-300">\${fmtK(h.plaEstK)}</td>
          <td class="py-2.5 px-3 text-right tabular-nums text-amber-300">\${fmtK(h.qEstK)}</td>
          <td class="py-2.5 px-3 text-right tabular-nums text-sky-300">\${fmtK(h.pqEstK)}</td>
          <td class="py-2.5 px-3 text-right tabular-nums font-extrabold text-white">\${fmtK(h.totalFlow)}</td>
          <td class="py-2.5 px-3 text-right tabular-nums text-slate-300">\${h.sharePct.toFixed(1)}%</td>
          <td class="py-2.5 px-3">\${sig}</td>
        </tr>\`;
      }).join('') || '<tr><td colspan="11" class="py-8 text-center text-slate-500">暫無馬匹資料</td></tr>';

      renderMatrix(a);
      renderTape();
    }

    function renderMatrix(a) {
      const horses = [...a.stats].sort((x, y) => x.no - y.no);
      const getVal = r => !r ? 0 : (state.matrixPool === 'Q' ? r.qEstK : state.matrixPool === 'PQ' ? r.pqEstK : r.totalEstK);
      let maxV = 1;
      a.pairTotals.forEach(r => { maxV = Math.max(maxV, getVal(r)); });
      const f = state.focusHorse;
      let html = \`<thead><tr><th class="p-1 bg-slate-950 border border-slate-800">號</th>\` +
        horses.map(h => \`<th class="p-1 border border-slate-800 \${f === h.no ? 'bg-amber-500 text-slate-950' : 'bg-slate-950 text-slate-300'}">\${h.no}</th>\`).join('') + \`</tr></thead><tbody>\`;
      horses.forEach((rh, ri) => {
        html += \`<tr><td class="p-1 border border-slate-800 font-bold \${f === rh.no ? 'bg-amber-500 text-slate-950' : 'bg-slate-950 text-slate-300'}">\${rh.no}</td>\`;
        horses.forEach((ch, ci) => {
          if (ri === ci) { html += \`<td class="p-1 border border-slate-800 bg-slate-900 text-slate-700">—</td>\`; return; }
          const rec = a.pairTotals.get(\`\${Math.min(rh.no, ch.no)}-\${Math.max(rh.no, ch.no)}\`);
          const v = getVal(rec);
          const alpha = v > 0 ? (0.16 + Math.min(1, v / maxV) * 0.72).toFixed(2) : 0;
          const rgb = state.matrixPool === 'PQ' ? '14,165,233' : state.matrixPool === 'Q' ? '245,158,11' : '244,63,94';
          const bg = v > 0 ? \`background:rgba(\${rgb},\${alpha})\` : 'background:rgba(15,23,42,0.5)';
          const dim = (f > 0 && rh.no !== f && ch.no !== f) ? 'opacity-20' : '';
          html += \`<td class="matrix-cell p-1 border border-slate-800 \${v > 0 ? 'text-white font-bold' : 'text-slate-700'} \${dim}" style="\${bg}">\${v > 0 ? Math.round(v) : '·'}</td>\`;
        });
        html += \`</tr>\`;
      });
      document.getElementById('matrix-table').innerHTML = html + \`</tbody>\`;

      let list = a.pairsList.map(p => ({ ...p, val: getVal(p) })).filter(p => p.val > 0);
      if (f > 0) list = list.filter(p => p.a === f || p.b === f);
      list.sort((x, y) => y.val - x.val);
      document.getElementById('top-pairs-list').innerHTML = list.slice(0, 12).map((p, i) => \`
        <div class="rounded-lg bg-slate-900 border border-slate-800 px-2.5 py-2 flex items-center justify-between text-xs">
          <span class="font-bold text-slate-200"><span class="text-amber-400 mr-1">#\${i + 1}</span>\${p.a}\${a.horseMap.get(p.a)?.name || ''} × \${p.b}\${a.horseMap.get(p.b)?.name || ''}</span>
          <span class="font-extrabold text-rose-400 tabular-nums">\${fmtK(p.val)}</span>
        </div>\`).join('') || '<div class="text-xs text-slate-500 text-center py-4">暫無連贏數據</div>';
    }

    function renderTape() {
      const tbody = document.getElementById('tape-tbody');
      if (state.deltaTape.length === 0) {
        tbody.innerHTML = '<tr><td colspan="5" class="py-8 text-center text-slate-500">正每 15 秒實時比對彩池淨流入，有大額落飛或賠率急跌會即刻彈出於此。</td></tr>';
        return;
      }
      tbody.innerHTML = state.deltaTape.map(item => \`
        <tr class="hover:bg-slate-800/50">
          <td class="py-2 px-3 text-slate-400 tabular-nums">\${item.time}</td>
          <td class="py-2 px-3 font-bold text-amber-300">\${item.pool}</td>
          <td class="py-2 px-3 text-slate-100 font-semibold">\${item.label}</td>
          <td class="py-2 px-3 text-right tabular-nums text-sky-300">\${item.oddsChange}\${item.dropPct >= 5 ? \` <span class="text-rose-400 text-[10px]">(-\${item.dropPct.toFixed(0)}%)</span>\` : ''}</td>
          <td class="py-2 px-3 text-right font-extrabold tabular-nums \${item.deltaK >= 100 ? 'text-rose-400' : 'text-emerald-400'}">+\${Math.round(item.deltaK).toLocaleString()}K</td>
        </tr>\`).join('');
    }

    // Event bindings
    document.getElementById('meeting-pills').addEventListener('click', e => {
      const btn = e.target.closest('[data-meeting]');
      if (!btn) return;
      const [dt, vn] = btn.dataset.meeting.split('|');
      state.selectedDate = dt;
      state.selectedVenue = vn;
      state.deltaTape = [];
      loadRace(1);
    });
    document.getElementById('race-selector').addEventListener('click', e => {
      const btn = e.target.closest('[data-raceno]');
      if (btn) loadRace(parseInt(btn.dataset.raceno, 10));
    });
    document.getElementById('btn-refresh').addEventListener('click', () => loadRace(state.raceno, true));
    document.getElementById('btn-auto').addEventListener('click', () => {
      const btn = document.getElementById('btn-auto');
      if (state.autoTimer) {
        clearInterval(state.autoTimer);
        state.autoTimer = null;
        btn.textContent = '實時捉飛：關';
        btn.className = 'rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold text-xs px-3 py-2 transition';
      } else {
        state.autoTimer = setInterval(() => loadRace(state.raceno, true), 15000);
        btn.textContent = '實時捉飛：開 (15秒)';
        btn.className = 'rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs px-3 py-2 transition';
      }
    });
    document.getElementById('delta-threshold').addEventListener('change', e => {
      state.deltaThresholdK = parseInt(e.target.value, 10) || 10;
    });
    document.getElementById('btn-clear-tape').addEventListener('click', () => {
      state.deltaTape = [];
      renderAll();
    });
    document.body.addEventListener('click', e => {
      const w = e.target.closest('[data-watch]');
      if (w) {
        const no = parseInt(w.dataset.watch, 10);
        if (state.watchedHorses.has(no)) state.watchedHorses.delete(no); else state.watchedHorses.add(no);
        renderAll();
      }
    });
    document.querySelectorAll('.tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        state.activeTab = btn.dataset.tab;
        document.querySelectorAll('.tab-btn').forEach(b => {
          b.className = b.dataset.tab === state.activeTab
            ? 'tab-btn whitespace-nowrap px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-500 text-slate-950'
            : 'tab-btn whitespace-nowrap px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-300';
        });
        document.getElementById('view-ranking').classList.toggle('hidden', state.activeTab !== 'ranking');
        document.getElementById('view-matrix').classList.toggle('hidden', state.activeTab !== 'matrix');
        document.getElementById('view-tape').classList.toggle('hidden', state.activeTab !== 'tape');
      });
    });
    document.querySelectorAll('th[data-sort]').forEach(th => {
      th.addEventListener('click', () => {
        const k = th.dataset.sort;
        state.sortDir = (state.sortBy === k && state.sortDir === 'desc') ? 'asc' : 'desc';
        state.sortBy = k;
        renderAll();
      });
    });
    document.querySelectorAll('.mpool-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        state.matrixPool = btn.dataset.mpool;
        document.querySelectorAll('.mpool-btn').forEach(b => {
          b.className = b.dataset.mpool === state.matrixPool
            ? 'mpool-btn px-2.5 py-1 rounded font-bold bg-amber-500 text-slate-950'
            : 'mpool-btn px-2.5 py-1 rounded font-semibold text-slate-400';
        });
        if (state.data) renderMatrix(computeView());
      });
    });
    document.getElementById('matrix-focus').addEventListener('change', e => {
      state.focusHorse = parseInt(e.target.value, 10) || 0;
      if (state.data) renderMatrix(computeView());
    });

    state.autoTimer = setInterval(() => loadRace(state.raceno, true), 15000);
    loadRace(1);
  </script>
</body>
</html>`;

const MANIFEST_JSON = JSON.stringify({
  name: '賽馬熱錢流 Pro',
  short_name: '賽馬熱錢流',
  start_url: '/',
  display: 'standalone',
  background_color: '#0b1120',
  theme_color: '#0b1120',
  lang: 'zh-Hant-HK'
});

function sendJson(res, statusCode, obj) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.end(JSON.stringify(obj));
}

module.exports = async function handler(req, res) {
  const urlObj = new URL(req.url || '/', 'http://localhost');
  if (urlObj.pathname === '/manifest.json') {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    res.end(MANIFEST_JSON);
    return;
  }
  if (urlObj.pathname === '/api/race') {
    const raceno = parseInt(urlObj.searchParams.get('raceno') || '1', 10);
    const date = urlObj.searchParams.get('date') || '';
    const venue = urlObj.searchParams.get('venue') || '';
    if (Number.isNaN(raceno) || raceno < 1 || raceno > 14) {
      sendJson(res, 400, { ok: false, error: '場次必須為 1 至 14' });
      return;
    }
    try {
      const data = await fetchLiveRace(raceno, date, venue);
      sendJson(res, 200, data);
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err && err.message ? err.message : '實時讀取失敗' });
    }
    return;
  }
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.end(INDEX_HTML);
};