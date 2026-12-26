# 架构与实现要点

> 面向维护者。用户安装请看 [INSTALL.md](INSTALL.md)。

## 组成

| 文件 | 作用 |
|---|---|
| `index.js` | Host（Node/ESM）。注册 `webServer` 两条 exact 路由；读 DSH 会话统计与 LHM 数据。 |
| `client.js` | Client（DSH Web 插件）。注册侧栏「系统监测」主题页 + 会话标题栏温度芯片。 |
| `cordis.patch.yml` | bundle 注入：`- insert: id dsh-sysmon-plus` |
| `dsh.plugin.json` | 插件管理器展示用元数据（name/description/version/entry/client） |
| `package.json` | `dsh.bundle.patch` / `dsh.client.platform = web`，exports main & client |
| `install.ps1` | Windows 一键安装 LHM + 插件（不属于运行时） |

## Host API

两条路由均要求 `GET`（其它方法返回 405）：

- `GET /api/dsh-sysmon-plus/snapshot`
  - `{ ok, at, system, sessions }`
  - `system`：`{ ok, at, cpu:{package,max,avg,load,power,cores[]}, gpu:{name,core,load,memLoad,memUsedMB,memTotalMB,memFreeMB,power,clock,fan,sharedUsedMB,sharedTotalMB}, ram:{max,dimms[],percent,usedGiB,availGiB}, disks[], fans[], nics[], network, mainboardTemps[] }`
  - `sessions`：`{ ok, listed, total, live, list[], costRate, costSymbol, at, notice }`；每个会话有 `id, shortId, title, workspace, cwd, live, running, idleSec, model, modelMs, decodeMs, decodeTokens, contextTokens, contextWindow, tokens, cost...`
  - 抓取 LHM `http://127.0.0.1:8085/data.json`（`DSH_SYSMON_LHM_URL` 可改）→ `collectSystem()`；失败时 `system.ok=false, error`，路由仍返回 200。
- `GET /api/dsh-sysmon-plus/temps`
  - 会话标题栏温度芯片用的轻量样本：`{ ok, at, cpu:{package,max,avg,load,power}, gpu:{name,core,load,memLoad,power}, ram:{percent,usedGiB,availGiB,max}, nvme:{max}, fans:[{name,rpm}] }`

### 共享显存

LHM 只提供专用显存 `GPU Memory Used/Total`。共享显存通过 Windows 性能计数器读取：

```powershell
Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUAdapterMemory |
  Sort-Object { [double]$_.DedicatedUsage + [double]$_.SharedUsage } -Descending |
  Select-Object -First 1
```

Host `readGpuAdapterMemory()` 用 `execFile(powershell.exe, ...)` 调用并取 `.SharedUsage`，**5 秒缓存**；
`system.gpu.sharedUsedMB = SharedUsage / 1MB`，`sharedTotalMB = (ram.usedGiB + ram.availGiB) * 1024 / 2`
（Windows 共享显存上限 = 系统 RAM 的一半）。非 Windows / 不可用 → 两字段为 `null`，UI 显示 `—` 与空轨道。

- 首次 `snapshot` 请求会包含 ~0.6s 的 PowerShell 启动时间；5s 内命中缓存 ~20ms。
- 路由失败不影响其余数据；`temps` 不读共享显存。

## 会话统计

`collectSessions()` 只读本机会话目录 / stats cache / `workspace.json`（不调用 `sessionQuery.filterSessions([])`，该调用会卡住）。
`idleSec` / `live` / `running` 来自会话统计投影与会话文件 mtime；成本按 `costRate`、`costSymbol` 换算到界面。

## Client Slots

- `sidebar.panellist` → `{ id: 'dsh-sysmon-plus', order: 41 }`（在「自动化任务」下方加入口）
- `main` → key `dsh-sysmon-plus`（整页）
- `conversation.session.header.actions` → `{ id: 'dsh-sysmon-plus-temp', order: 3 }`（温度芯片，原 dsh-temp-monitor 合并而来）
- 旧插件 `dsh-temp-monitor` 必须卸载，否则两个温度芯片并存（1.1.0 起已并入）。

## 页面布局关键点（1.2.0）

- 系统资源 2×3 磁贴：宽屏 `grid-template-rows: minmax(150px,1fr) auto`，下排按内容取高（约 118px），上排占剩余高度；
  `.sysmon-tile-body` 为 `container-type:size`，圆环用 `clamp(56px,62cqh,112px)` 随高度放大。
- 上排底部：CPU「核心」24 个等尺寸色块按 `loadDepth(v)=round(max(.06,(v/100)^.55)*100)` 与轨道 `color-mix`；
  内存「内存条温度」一条 DIMM 一根 6px 条；GPU「专用显存」「共享显存」并排两条。
- 颜色：`METER_COLOR = var(--dsw-alias-state-warn-primary,#f59e0b)`，Ring/Bar/DIMM/CPU 色块统一用它；
  `heatColor()` 只用于温度文字 ≥80°C 告警。
- 下排对齐：硬盘 `disk-top` 行高 17.4px + gap3 + 6px bar = 26.4px；风扇/网络网格 `grid-auto-rows:26.4px; gap:4px`，
  `padding-top:14.7px` 使文字行**垂直中心**对齐磁盘进度条中心。行数由 ResizeObserver 按 `.sysmon-fan-fit` 高度算：
  `rowsFit=floor((h-14.7+4+1.5)/30.4)`，容量 `rowsFit×2`。
- 风扇排序 `orderFans()`：CPU 风扇 → GPU 风扇 → 其它系统风扇。LHM 无 CPU 标签，取最高转速的非 GPU 风扇作为 CPU 风扇。
- 媒体/容器查询断点按 `.sysmon-page` 内容宽（≤900 / ≤620px）切换 2 列 / 单列整页滚动。

## 依赖

- 运行时零 npm 依赖；只用 Node 内置（`node:fs`, `node:path`, `node:os`, `node:child_process`）和原生 `fetch`。
- 浏览器 API：CSS container queries、`color-mix`、`cqh` 单位、ResizeObserver（DSH NEXT 2.0.29 自带 Chromium 满足）。
- 外部软件：LibreHardwareMonitor（Windows，需管理员读取传感器）；由 `install.ps1` 自动下载并配置 Web 服务
  （`runWebServerMenuItem`/`listenerIp`/`listenerPort`）、托盘行为（`startMinMenuItem`/`minTrayMenuItem`/`minCloseMenuItem`）
  和 AtLogOn + Highest 计划任务 `LibreHardwareMonitor`。
- `DSH_SYSMON_LHM_URL`：自定义 LHM URL；`DSH_HOME`：会话数据目录（DSH 默认提供）。
