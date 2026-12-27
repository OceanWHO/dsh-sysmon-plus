/**
 * Host half of dsh-sysmon-plus — DSH 系统与项目监测.
 *
 * One read-only snapshot endpoint that the client polls at a user-chosen
 * interval (>= 1s):
 *   GET /api/dsh-sysmon-plus/snapshot
 *
 * It returns
 *   system   — LibreHardwareMonitor snapshot (CPU / memory / GPU / VRAM /
 *              fans / NVMe & SSD temps, usage, read-write rates) plus the
 *              drive-letter space usage of this machine.
 *   sessions — every DSH session with activity in the last 60 minutes,
 *              from sessionQuery (title, cwd, live) joined with the session
 *              log file mtimes (last activity) and workspace.json titles.
 */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { execFile } from 'node:child_process';

const LHM_URL = process.env.DSH_SYSMON_LHM_URL || 'http://127.0.0.1:8085/data.json';
const SNAPSHOT_PATH = '/api/dsh-sysmon-plus/snapshot';
// Header temperature chip (feature merged from dsh-temp-monitor, 1.1.0).
const TEMPS_PATH = '/api/dsh-sysmon-plus/temps';
const DSH_HOME = process.env.DSH_HOME || join(homedir(), '.dsh');
const SESSIONS_DIR = join(DSH_HOME, 'sessions');
const WORKSPACE_FILE = join(DSH_HOME, 'storages', 'workspace.json');
const ACTIVE_WINDOW_MS = 60 * 60 * 1000;
const MAX_SESSIONS = 60;

/** "38.0 °C" -> 38; "—" -> null */
function num(s) {
  const m = /-?\d+(?:\.\d+)?/.exec(String(s ?? ''));
  return m ? Number(m[0]) : null;
}

/* ------------------------------------------------------------------ */
/*  LHM system snapshot                                                */
/* ------------------------------------------------------------------ */

function collectSystem(root) {
  const out = {
    ok: false,
    at: Date.now(),
    cpu: { package: null, max: null, avg: null, load: null, power: null, cores: [] },
    gpu: { name: null, core: null, load: null, memLoad: null, memUsedMB: null, memTotalMB: null, memFreeMB: null, power: null, clock: null, fan: null, sharedUsedMB: null, sharedTotalMB: null },
    ram: { max: null, dimms: [], percent: null, usedGiB: null, availGiB: null },
    vmem: { percent: null, usedGiB: null, availGiB: null },
    battery: null,
    disks: [],
    fans: [],
    nics: [],
    network: null,
    mainboardTemps: [],
  };

  const computer = (root && root.Children && root.Children[0]) || null;
  if (!computer) return out;

  const walkSensors = (node, acc) => {
    for (const c of node.Children || []) {
      if (c.Type && typeof c.Value === 'string') {
        acc.push({ type: c.Type, text: String(c.Text || ''), value: num(c.Value), raw: c.Value });
      }
      if (c.Children && c.Children.length) walkSensors(c, acc);
    }
  };

  for (const hw of computer.Children || []) {
    const hwText = String(hw.Text || '');
    const hwId = String(hw.HardwareId || '');
    const all = [];
    walkSensors(hw, all);
    const pick = (type, text) => {
      const s = all.find((x) => x.type === type && x.text === text);
      return s ? s.value : null;
    };

    if (hwId.startsWith('/intelcpu') || hwId.startsWith('/amdcpu')) {
      out.cpu.package = pick('Temperature', 'CPU Package');
      out.cpu.max = pick('Temperature', 'Core Max');
      out.cpu.avg = pick('Temperature', 'Core Average');
      out.cpu.load = pick('Load', 'CPU Total');
      out.cpu.power = pick('Power', 'CPU Package');
      // Per-core load / temperature where present.
      const cores = [];
      const coreNames = [];
      for (const s of all) {
        if (s.type === 'Load' && /^CPU Core #\d+$/.test(s.text)) coreNames.push(s.text);
      }
      for (const name of coreNames) {
        cores.push({
          name: name.replace('CPU Core #', ''),
          load: pick('Load', name),
          temp: pick('Temperature', name),
        });
      }
      out.cpu.cores = cores;
    } else if (hwId.startsWith('/gpu')) {
      out.gpu.name = hwText;
      out.gpu.core = pick('Temperature', 'GPU Core') ?? pick('Temperature', 'GPU Hot Spot');
      // Intel iGPUs may have no "GPU Core" load (but D3D 3D / GPU Render/Compute) and no "GPU Package" power (but "GPU Power").
      let gload = pick('Load', 'GPU Core');
      if (gload === null) gload = pick('Load', 'GPU Render/Compute');
      if (gload === null) gload = pick('Load', 'D3D 3D');
      if (gload === null) {
        const cand = all.filter((s) => s.type === 'Load' && s.value !== null && !/memory/i.test(s.text));
        if (cand.length) gload = Math.max(...cand.map((s) => s.value));
      }
      out.gpu.load = gload;
      out.gpu.memLoad = pick('Load', 'GPU Memory');
      out.gpu.power = pick('Power', 'GPU Package') ?? pick('Power', 'GPU Power') ?? pick('Power', 'GPU SoC');
      out.gpu.clock = pick('Clock', 'GPU Core');
      out.gpu.fan = pick('Fan', 'GPU Fan');
      out.gpu.memUsedMB = pick('SmallData', 'GPU Memory Used');
      out.gpu.memTotalMB = pick('SmallData', 'GPU Memory Total');
      out.gpu.memFreeMB = pick('SmallData', 'GPU Memory Free');
    } else if (hwId === '/ram') {
      out.ram.percent = pick('Load', 'Memory');
      out.ram.usedGiB = pick('Data', 'Memory Used');
      out.ram.availGiB = pick('Data', 'Memory Available');
    } else if (hwId === '/vram') {
      // LHM's "Virtual Memory": commit charge (used + available = total).
      out.vmem.percent = pick('Load', 'Memory');
      out.vmem.usedGiB = pick('Data', 'Memory Used');
      out.vmem.availGiB = pick('Data', 'Memory Available');
    } else if (hwId.startsWith('/battery')) {
      // LHM 0.9.6+ Battery hardware; sensor names are renamed to Charge Rate / Discharge Rate while active.
      if (!out.battery) {
        const chargeRate = pick('Power', 'Charge Rate');
        const dischargeRate = pick('Power', 'Discharge Rate');
        const rawRate = chargeRate !== null ? chargeRate : (dischargeRate !== null ? dischargeRate : pick('Power', 'Charge/Discharge Rate'));
        const cur = pick('Current', 'Charge Current') ?? pick('Current', 'Discharge Current') ?? pick('Current', 'Charge/Discharge Current');
        const state = chargeRate !== null ? 'charging' : (dischargeRate !== null ? 'discharging' : null);
        const remTime = pick('TimeSpan', 'Remaining Time (Estimated)');
        out.battery = {
          name: hwText || 'Battery',
          level: pick('Level', 'Charge Level'),
          state,
          powerW: rawRate !== null ? Math.abs(rawRate) : null,
          currentA: cur !== null ? Math.abs(cur) : null,
          voltage: pick('Voltage', 'Voltage'),
          temp: pick('Temperature', 'Battery Temperature'),
          remainingMWh: pick('Energy', 'Remaining Capacity'),
          fullMWh: pick('Energy', 'Fully-Charged Capacity'),
          designedMWh: pick('Energy', 'Designed Capacity'),
          remainingSec: remTime !== null ? Math.round(remTime) : null,
        };
      }
    } else if (hwId.startsWith('/memory/dimm')) {
      for (const s of all) {
        if (s.type === 'Temperature' && s.text.startsWith('DIMM #') && s.value !== null) {
          out.ram.dimms.push({ name: s.text, value: s.value });
        }
      }
    } else if (hwId.startsWith('/nvme') || hwId.startsWith('/ssd') || hwId.startsWith('/hdd')) {
      const get = (type, text) => {
        const s = all.find((x) => x.type === type && x.text === text);
        return s ? s.value : null;
      };
      out.disks.push({
        name: hwText,
        kind: hwId.startsWith('/nvme') ? 'NVMe' : hwId.startsWith('/ssd') ? 'SSD' : 'HDD',
        temp: get('Temperature', 'Composite Temperature') ?? get('Temperature', 'Temperature'),
        usedPct: get('Load', 'Used Space'),
        freeGB: get('Data', 'Free Space'),
        totalGB: get('Data', 'Total Space'),
        readRate: get('Throughput', 'Read Rate'),
        writeRate: get('Throughput', 'Write Rate'),
        life: get('Level', 'Life'),
        dataWrittenGB: get('Data', 'Data Written'),
      });
    } else if (hwId.startsWith('/nic')) {
      // Network adapters: LHM reports rates in KB/s and totals in GB.
      out.nics.push({
        name: hwText,
        util: pick('Load', 'Network Utilization'),
        upKBps: pick('Throughput', 'Upload Speed'),
        downKBps: pick('Throughput', 'Download Speed'),
        uploadedGB: pick('Data', 'Data Uploaded'),
        downloadedGB: pick('Data', 'Data Downloaded'),
      });
    } else if (hwId.startsWith('/lpc')) {
      // Nuvoton super-I/O: CPU core reading from the board + motherboard temps.
      for (const s of all) {
        if (s.type === 'Temperature' && s.value !== null && s.value > 5 && s.value < 100) {
          if (s.text === 'CPU Core') out.cpu.motherboard = s.value;
          else out.mainboardTemps.push({ name: s.text, value: s.value });
        }
      }
    }

    // Fan sensors live under the motherboard's super-I/O child and the GPU.
    for (const s of all) {
      if (s.type === 'Fan' && s.value !== null && s.value > 0) {
        out.fans.push({ name: s.text, rpm: s.value, hw: hwText });
      }
    }
  }

  const maxOf = (arr) => {
    let m = null;
    for (const v of arr) if (v !== null && (m === null || v > m)) m = v;
    return m;
  };
  out.ram.max = maxOf(out.ram.dimms.map((d) => d.value));
  if (out.vmem.percent === null && out.vmem.usedGiB !== null && out.vmem.availGiB !== null) {
    const totalVm = out.vmem.usedGiB + out.vmem.availGiB;
    if (totalVm > 0) out.vmem.percent = Math.round(out.vmem.usedGiB / totalVm * 1000) / 10;
  }

  // Pick the "active" adapter: most traffic right now, else highest utilization,
  // else the first with any counter at all.
  if (out.nics.length > 0) {
    const score = (n) => (n.upKBps || 0) + (n.downKBps || 0);
    const byTraffic = out.nics.slice().sort((a, b) => score(b) - score(a))[0];
    const byUtil = out.nics.slice().sort((a, b) => (b.util || 0) - (a.util || 0))[0];
    const chosen = (byTraffic && score(byTraffic) > 0) ? byTraffic : (byUtil && (byUtil.util || 0) > 0 ? byUtil : out.nics[0]);
    out.network = chosen;
  }

  out.ok = true;
  return out;
}

/* ------------------------------------------------------------------ */
/*  Header temperature chip (merged from dsh-temp-monitor, 1.1.0)      */
/* ------------------------------------------------------------------ */

/** Fetch LHM once and build the sysmon system snapshot (ok:false on failure). */
async function fetchSystem() {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 4000);
    try {
      const r = await fetch(LHM_URL, { signal: ctrl.signal });
      if (!r.ok) throw new Error('LHM HTTP ' + r.status);
      const data = await r.json();
      return collectSystem(data);
    } finally {
      clearTimeout(timer);
    }
  } catch (error) {
    return {
      ok: false,
      at: Date.now(),
      error: 'LibreHardwareMonitor unreachable: ' + (error && error.message ? error.message : String(error)),
    };
  }
}

/* ------------------------------------------------------------------ */
/*  Shared GPU memory (1.1.2): LHM only exposes dedicated VRAM.         */
/*  Windows GPU Adapter Memory perf counters expose SharedUsage too.    */
/* ------------------------------------------------------------------ */

const WIN_PS = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
let gpuMemMemo = { at: 0, value: null, pending: false };

function queryGpuAdapterMemory() {
  if (process.platform !== 'win32') return Promise.resolve(null);
  const script = '$ErrorActionPreference = "SilentlyContinue"; $x = Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUAdapterMemory | Sort-Object { [double]$_.DedicatedUsage + [double]$_.SharedUsage } -Descending | Select-Object -First 1; if ($x) { [Console]::Write([string]$x.DedicatedUsage + " " + [string]$x.SharedUsage) }';
  return new Promise((resolve) => {
    try {
      execFile(WIN_PS, ['-NoProfile', '-NonInteractive', '-Command', script], { timeout: 4000, windowsHide: true }, (error, stdout) => {
        if (error) { resolve(null); return; }
        const p = String(stdout || '').trim().split(/\s+/);
        const d = Number(p[0]); const s = Number(p[1]);
        if (Number.isFinite(d) && Number.isFinite(s) && s >= 0) resolve({ dedicatedBytes: d, sharedBytes: s });
        else resolve(null);
      });
    } catch { resolve(null); }
  });
}

function refreshGpuAdapterMemory() {
  if (gpuMemMemo.pending) return;
  gpuMemMemo.pending = true;
  queryGpuAdapterMemory().then((value) => {
    if (value) gpuMemMemo.value = value;
    gpuMemMemo.at = Date.now();
  }).catch(() => {}).finally(() => { gpuMemMemo.pending = false; });
}

/** Stale-while-revalidate: never block a snapshot on PowerShell startup (~0.3-0.6s).
 *  Returns the last value immediately and refreshes it in the background when stale (5s). */
function getGpuAdapterMemory() {
  const now = Date.now();
  if (!gpuMemMemo.at || now - gpuMemMemo.at >= 5000) refreshGpuAdapterMemory();
  return gpuMemMemo.value;
}


/* ------------------------------------------------------------------ */
/*  Windows fallbacks: battery + virtual memory (LHM may omit them)     */
/*    Win32_Battery is used only when LHM has no /battery hardware;     */
/*    Win32_OperatingSystem virtual memory only when LHM has no /vram. */
/* ------------------------------------------------------------------ */

let winAuxMemo = { at: 0, value: null, pending: false };

function queryWindowsAux() {
  if (process.platform !== 'win32') return Promise.resolve(null);
  const script = "$ErrorActionPreference='SilentlyContinue'; $o=@{}; $b=Get-CimInstance Win32_Battery | Select-Object -First 1; if($b){ $bobj=@{ name=[string]$b.Name; status=[int]$b.BatteryStatus }; if($null -ne $b.EstimatedChargeRemaining){ $bobj['level']=[double]$b.EstimatedChargeRemaining }; if($null -ne $b.EstimatedRunTime){ $bobj['runTimeMin']=[double]$b.EstimatedRunTime }; if($null -ne $b.DesignVoltage){ $bobj['designVoltageMv']=[double]$b.DesignVoltage }; $o['battery']=$bobj }; $os=Get-CimInstance Win32_OperatingSystem; if($os){ $o['totalVirtualKB']=[double]$os.TotalVirtualMemorySize; $o['freeVirtualKB']=[double]$os.FreeVirtualMemory }; $o | ConvertTo-Json -Compress";
  return new Promise((resolve) => {
    try {
      execFile(WIN_PS, ['-NoProfile', '-NonInteractive', '-Command', script], { timeout: 5000, windowsHide: true }, (error, stdout) => {
        if (error) { resolve(null); return; }
        try { const text = String(stdout || '').trim(); resolve(text ? JSON.parse(text) : null); } catch { resolve(null); }
      });
    } catch { resolve(null); }
  });
}

function refreshWindowsAux() {
  if (winAuxMemo.pending) return;
  winAuxMemo.pending = true;
  queryWindowsAux().then((value) => {
    if (value) winAuxMemo.value = value;
    winAuxMemo.at = Date.now();
  }).catch(() => {}).finally(() => { winAuxMemo.pending = false; });
}

/** Last known battery/virtual-memory values; refresh runs in the background (60s). */
function getWindowsAux() {
  const now = Date.now();
  if (!winAuxMemo.at || now - winAuxMemo.at >= 60000) refreshWindowsAux();
  return winAuxMemo.value;
}

function batteryFromWinAux(aux) {
  const b = aux && aux.battery;
  if (!b) return null;
  const status = Number(b.status) || 0;
  let state = null;
  if (status >= 6 && status <= 9) state = 'charging';
  else if (status === 3) state = 'full';
  const rt = Number(b.runTimeMin);
  const dv = Number(b.designVoltageMv);
  return {
    name: b.name ? String(b.name) : 'Battery',
    level: typeof b.level === 'number' && Number.isFinite(b.level) ? b.level : null,
    state, powerW: null, currentA: null,
    voltage: Number.isFinite(dv) && dv > 0 ? dv / 1000 : null,
    temp: null, remainingMWh: null, fullMWh: null, designedMWh: null,
    remainingSec: Number.isFinite(rt) && rt > 0 && rt < 100000 ? Math.round(rt * 60) : null,
    source: 'windows',
  };
}

function vmemFromWinAux(aux) {
  const total = Number(aux && aux.totalVirtualKB);
  const free = Number(aux && aux.freeVirtualKB);
  if (!Number.isFinite(total) || total <= 0 || !Number.isFinite(free)) return null;
  const used = total - free;
  return { percent: Math.round(used / total * 1000) / 10, usedGiB: Math.round(used / 1048576 * 10) / 10, availGiB: Math.round(free / 1048576 * 10) / 10 };
}

/** Compact temperature sample for the session-header chip (was /api/dsh-temp/sample). */
function tempSample(system) {
  if (!system || !system.ok) {
    return { ok: false, at: Date.now(), error: (system && system.error) || 'LibreHardwareMonitor unreachable' };
  }
  let diskMax = null;
  for (const d of system.disks || []) {
    if (d.temp !== null && d.temp !== undefined && (diskMax === null || d.temp > diskMax)) diskMax = d.temp;
  }
  return {
    ok: true,
    at: system.at,
    cpu: {
      package: system.cpu.package, max: system.cpu.max, avg: system.cpu.avg,
      load: system.cpu.load, power: system.cpu.power,
    },
    gpu: {
      name: system.gpu.name, core: system.gpu.core, load: system.gpu.load,
      memLoad: system.gpu.memLoad, power: system.gpu.power,
    },
    ram: {
      percent: system.ram.percent, usedGiB: system.ram.usedGiB,
      availGiB: system.ram.availGiB, max: system.ram.max,
    },
    nvme: { max: diskMax },
    fans: (system.fans || []).map((f) => ({ name: f.name, rpm: f.rpm })),
  };
}

async function tempsHandler(req, res) {
  const send = (status, body) => {
    res.writeHead(status, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer',
    });
    res.end(JSON.stringify(body));
  };
  if (req.method !== 'GET') { send(405, { ok: false, error: 'method not allowed' }); return; }
  const system = await fetchSystem();
  send(200, tempSample(system));
}

/* ------------------------------------------------------------------ */
/*  Session activity                                                   */
/* ------------------------------------------------------------------ */

/** Read the newest mtime per session id from the sessions directory. */
function sessionActivityMap() {
  const map = new Map();
  if (!existsSync(SESSIONS_DIR)) return map;
  let buckets;
  try { buckets = readdirSync(SESSIONS_DIR, { withFileTypes: true }); } catch { return map; }
  for (const b of buckets) {
    if (!b.isDirectory()) continue;
    const bucketPath = join(SESSIONS_DIR, b.name);
    let sessionDirs;
    try { sessionDirs = readdirSync(bucketPath, { withFileTypes: true }); } catch { continue; }
    for (const sd of sessionDirs) {
      if (!sd.isDirectory() || !sd.name.startsWith('session-')) continue;
      const dirPath = join(bucketPath, sd.name);
      let files;
      try { files = readdirSync(dirPath); } catch { continue; }
      let latest = 0;
      for (const f of files) {
        try {
          const st = statSync(join(dirPath, f));
          if (st.mtimeMs > latest) latest = st.mtimeMs;
        } catch {}
      }
      if (latest > 0) {
        const prev = map.get(sd.name);
        if (prev === undefined || latest > prev) map.set(sd.name, latest);
      }
    }
  }
  return map;
}

/** path -> workspace title from storages/workspace.json */
function workspaceTitles() {
  const map = new Map();
  try {
    const j = JSON.parse(readFileSync(WORKSPACE_FILE, 'utf8'));
    const ws = (j && j.tables && j.tables.workspaces) || {};
    for (const id of Object.keys(ws)) {
      const w = ws[id];
      if (!w || typeof w.path !== 'string') continue;
      const norm = w.path.replace(/[\\/]+$/, '').toLowerCase();
      map.set(norm, { title: String(w.title || w.path), id, path: w.path });
    }
  } catch {}
  return map;
}

/** Resolve `promise` or reject after `ms`; never interrupts the original work. */
function withTimeout(promise, ms, label) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error(label + ' timeout after ' + ms + 'ms'));
    }, ms);
    Promise.resolve(promise).then(
      (v) => { if (settled) return; settled = true; clearTimeout(timer); resolve(v); },
      (e) => { if (settled) return; settled = true; clearTimeout(timer); reject(e); },
    );
  });
}

/**
 * Session list with metrics read from the persisted projection cache
 * (`storages/session_projcache/sessions/session-*.json`).
 *
 * Returns every session (title, workspace, last activity, live/running) plus
 * the four metrics the tiles sort on:
 *   contextTokens  — contextPressure.surfaceTokens (current context length)
 *   contextWindow  — contextPressure.contextWindow
 *   modelMs        — sessionStats.llmMs (model wall time)
 *   tokens         — tokenUsage.totals (input + output + cache)
 *   model          — modelSelection.lastUsed.model
 *
 * No 60-minute filter any more: the client sorts all sessions by the chosen
 * key and renders the top 2x3 tiles.
 */
const PROJECTION_DIR = join(DSH_HOME, 'storages', 'session_projcache', 'sessions');
const COST_LEDGER = join(DSH_HOME, 'storages', 'cost-meter', 'ledger.json');
let projMemo = { at: 0, map: new Map() };
let costMetaMemo = { at: 0, meta: { rate: 7.2, symbol: '¥' } };

/** Display currency for costUsage costs (USD): cost-meter ledger exchangeRate/symbol. */
function readCostMeta() {
  const now = Date.now();
  if (now - costMetaMemo.at < 30000) return costMetaMemo.meta;
  let meta = { rate: 7.2, symbol: '¥' };
  try {
    const j = JSON.parse(readFileSync(COST_LEDGER, 'utf8'));
    const c = (j && j.config) || {};
    if (typeof c.exchangeRate === 'number' && c.exchangeRate > 0) meta.rate = c.exchangeRate;
    if (typeof c.symbol === 'string' && c.symbol) meta.symbol = c.symbol;
  } catch {}
  costMetaMemo = { at: now, meta };
  return meta;
}

function readProjections() {
  const now = Date.now();
  if (now - projMemo.at < 1500) return projMemo.map;
  const map = new Map();
  let names;
  try { names = readdirSync(PROJECTION_DIR); } catch { projMemo = { at: now, map }; return map; }
  for (const name of names) {
    if (!name.endsWith('.json')) continue;
    const id = name.slice(0, -5);
    try {
      const j = JSON.parse(readFileSync(join(PROJECTION_DIR, name), 'utf8'));
      const rows = (j && j.record && j.record.rows) || {};
      const val = (k) => (rows[k] && rows[k].val !== undefined ? rows[k].val : null);
      const st = val('sessionStats') || {};
      const mu = val('tokenUsage') || {};
      const tot = mu.totals || {};
      const cp = val('contextPressure') || {};
      const ms = val('modelSelection') || {};
      const lastUsed = ms.lastUsed || null;
      const cu = val('costUsage') || {};
      const cuTot = cu.totals || {};
      const title = val('title');
      const lm = val('sessionListMetadata') || {};
      const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
      const input = num(tot.uncachedInputTokens);
      const output = num(tot.outputTokens);
      const cacheRead = num(tot.cacheReadTokens);
      const cacheWrite = num(tot.cacheWriteTokens);
      map.set(id, {
        title: typeof title === 'string' && title.length > 0 ? title : null,
        // modelSelection covers only sessions that picked a model explicitly;
        // costUsage.model is the per-session billing model fallback.
        model: lastUsed && lastUsed.model ? String(lastUsed.model) : (cu.model && cu.model !== 'default' ? String(cu.model) : null),
        provider: lastUsed && lastUsed.provider ? String(lastUsed.provider) : (cu.provider ? String(cu.provider) : null),
        modelMs: typeof st.llmMs === 'number' ? st.llmMs : null,
        decodeMs: typeof st.decodeMs === 'number' ? st.decodeMs : null,
        decodeTokens: typeof st.decodeTokens === 'number' ? st.decodeTokens : null,
        contextTokens: typeof cp.surfaceTokens === 'number' ? cp.surfaceTokens : null,
        contextWindow: typeof cp.contextWindow === 'number' ? cp.contextWindow : null,
        tokensInput: input,
        tokensOutput: output,
        tokensCacheRead: cacheRead,
        tokens: input + output + cacheRead + cacheWrite,
        cost: typeof cuTot.cost === 'number' && Number.isFinite(cuTot.cost) ? cuTot.cost : null,
        lastPromptAt: typeof lm.lastPromptAt === 'number' ? lm.lastPromptAt : null,
      });
    } catch {}
  }
  projMemo = { at: now, map };
  return map;
}

async function collectSessions(ctx) {
  const t0 = Date.now();
  const costMeta = readCostMeta();
  const base = { ok: false, listed: 0, total: 0, live: 0, list: [], at: Date.now(), notice: null, costRate: costMeta.rate, costSymbol: costMeta.symbol };

  // Disk: last activity per session id + workspace membership.
  const activity = sessionActivityMap();
  let workspaces = {};
  let archived = new Set();
  try {
    const j = JSON.parse(readFileSync(WORKSPACE_FILE, 'utf8'));
    workspaces = (j && j.tables && j.tables.workspaces) || {};
    for (const sid of (j && j.global && j.global.archivedSessionIds) || []) archived.add(String(sid));
  } catch {}

  const sessionWs = new Map();
  for (const wid of Object.keys(workspaces)) {
    const w = workspaces[wid];
    if (!w || typeof w !== 'object') continue;
    for (const sid of (Array.isArray(w.sessionIds) ? w.sessionIds : [])) {
      sessionWs.set(String(sid), { title: String(w.title || w.path || ''), path: String(w.path || '') });
    }
  }

  // Live sessions (best effort) from the in-memory SessionStore.
  const liveIds = new Set();
  try {
    const store = ctx.get('sessions');
    const map = store && (store.store || store.sessions || store._store);
    if (map && typeof map.keys === 'function') {
      for (const k of map.keys()) liveIds.add(String(k));
    }
  } catch {}

  const projections = readProjections();

  const ids = new Set();
  for (const id of sessionWs.keys()) ids.add(id);
  for (const id of activity.keys()) ids.add(id);
  for (const id of projections.keys()) ids.add(id);

  const now = Date.now();
  let live = 0;
  const list = [];
  for (const id of ids) {
    if (!id.startsWith('session-')) continue;
    const isLive = liveIds.has(id);
    if (archived.has(id) && !isLive) continue;
    const last = activity.get(id) || 0;
    const ws = sessionWs.get(id);
    const p = projections.get(id) || null;
    const short = id.replace(/^session-/, '').slice(0, 8);
    list.push({
      id,
      shortId: short,
      title: (p && p.title) || (ws && ws.title ? ws.title + ' · ' + short : '（会话 ' + short + '）'),
      workspace: ws ? ws.title : '',
      cwd: ws ? ws.path : '',
      live: isLive,
      running: isLive && last > now - 30000,
      lastActivity: last || null,
      idleSec: last ? Math.max(0, Math.round((now - last) / 1000)) : null,
      model: p ? p.model : null,
      provider: p ? p.provider : null,
      modelMs: p ? p.modelMs : null,
      decodeMs: p ? p.decodeMs : null,
      decodeTokens: p ? p.decodeTokens : null,
      contextTokens: p ? p.contextTokens : null,
      contextWindow: p ? p.contextWindow : null,
      tokens: p ? p.tokens : null,
      tokensInput: p ? p.tokensInput : null,
      tokensOutput: p ? p.tokensOutput : null,
      cost: p ? p.cost : null,
      lastPromptAt: p ? p.lastPromptAt : null,
    });
    if (isLive) live++;
  }
  list.sort((a, b) => (b.lastActivity || 0) - (a.lastActivity || 0));

  base.ok = true;
  base.total = list.length;
  base.listed = list.length;
  base.live = live;
  base.list = list;
  try { ctx.logger?.info?.('dsh-sysmon-plus: sessions %d days from cache @%dms', list.length, Date.now() - t0); } catch {}
  return base;
}

/* Stale-while-revalidate session cache: a slow filesystem scan must not block the snapshot.
   Every request gets the last completed result immediately; a rebuild runs in the background. */
let sessionsMemo = { at: 0, value: null, pending: false };

function refreshSessions(ctx) {
  if (sessionsMemo.pending) return;
  sessionsMemo.pending = true;
  collectSessions(ctx).then((value) => {
    if (value) sessionsMemo.value = value;
    sessionsMemo.at = Date.now();
  }).catch(() => {}).finally(() => { sessionsMemo.pending = false; });
}

async function readSessionsSWR(ctx) {
  const now = Date.now();
  if (!sessionsMemo.value) {
    const value = await collectSessions(ctx);
    sessionsMemo.value = value;
    sessionsMemo.at = Date.now();
    return value;
  }
  if (now - sessionsMemo.at >= 500) refreshSessions(ctx);
  return sessionsMemo.value;
}

/* ------------------------------------------------------------------ */
/*  Drives (fs.statfsSync, Node >= 18.15)                              */
/* ------------------------------------------------------------------ */

function driveUsage() {
  const out = [];
  try {
    if (typeof require === 'undefined') return out; // ESM has no require; fall through to dynamic import below
  } catch {}
  return out;
}

/* ------------------------------------------------------------------ */
/*  Route                                                              */
/* ------------------------------------------------------------------ */

export const inject = ['webServer'];

export function apply(ctx) {
  ctx.effect(() => {
    let dispose;
    let disposeTemps;
    try {
      const webServer = ctx.get('webServer');
      if (!webServer || typeof webServer.register !== 'function') {
        ctx.logger?.warn?.('dsh-sysmon-plus: webServer service unavailable');
        return undefined;
      }
      dispose = webServer.register({
        kind: 'exact',
        path: SNAPSHOT_PATH,
        handler: async (req, res) => {
          const send = (status, body) => {
            res.writeHead(status, {
              'content-type': 'application/json; charset=utf-8',
              'cache-control': 'no-store',
              'referrer-policy': 'no-referrer',
            });
            res.end(JSON.stringify(body));
          };
          if (req.method !== 'GET') { send(405, { ok: false, error: 'method not allowed' }); return; }

          // System part (LHM).
          const system = await fetchSystem();
          if (system && system.ok) {
            try {
              const gm = getGpuAdapterMemory();
              if (gm) {
                const MB = 1024 * 1024;
                system.gpu.sharedUsedMB = Math.round(gm.sharedBytes / MB * 10) / 10;
                const totalGiB = (system.ram.usedGiB || 0) + (system.ram.availGiB || 0);
                if (totalGiB > 0) system.gpu.sharedTotalMB = Math.round(totalGiB * 1024 / 2); // Windows: shared GPU limit = half of RAM
              }
            } catch { /* shared memory is best-effort; leave fields null */ }
          }

          // Battery / virtual-memory fallbacks: only if LHM did not provide them.
          if (system && system.ok) {
            try {
              const needBatt = !system.battery;
              const needVm = !system.vmem || system.vmem.percent === null;
              if (needBatt || needVm) {
                const aux = getWindowsAux();
                if (aux) {
                  if (needBatt) { const b = batteryFromWinAux(aux); if (b) system.battery = b; }
                  if (needVm) { const vm = vmemFromWinAux(aux); if (vm) system.vmem = vm; }
                }
              }
            } catch {}
          }

          // Sessions part.
          let sessions;
          try {
            sessions = await readSessionsSWR(ctx);
          } catch (error) {
            sessions = { ok: false, windowMinutes: 60, listed: 0, total: 0, live: 0, list: [], notice: String(error && error.message || error) };
          }

          send(200, { ok: true, at: Date.now(), system, sessions });
        },
      });
      try {
        disposeTemps = webServer.register({ kind: 'exact', path: TEMPS_PATH, handler: tempsHandler });
      } catch (error) {
        ctx.logger?.warn?.('dsh-sysmon-plus: temps route registration failed: ' + (error && error.message ? error.message : String(error)));
      }
    } catch (error) {
      ctx.logger?.warn?.('dsh-sysmon-plus: route registration failed: ' + (error && error.message ? error.message : String(error)));
    }
    try {
      // Warm the PowerShell + session caches so the first snapshot is fast.
      refreshGpuAdapterMemory();
      refreshWindowsAux();
      readSessionsSWR(ctx).catch(() => {});
    } catch {}
    return () => {
      try { if (typeof dispose === 'function') dispose(); } catch {}
      try { if (typeof disposeTemps === 'function') disposeTemps(); } catch {}
    };
  }, 'dsh-sysmon-plus: routes');
}
