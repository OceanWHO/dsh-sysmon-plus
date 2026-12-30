# Changelog

## 1.3.2 — 2026-12-30（真实运行状态：后台任务运行中不再被误判为不活跃）

- **现象**：会话在执行后台任务时，DSH 会话列表名称前的动态状态仍在转，但本插件的会话磁贴显示「在线/空闲」而非「运行中」。
- **根因**：host `collectSessions` 的 `running = isLive && lastActivity(mtime) 在 30 秒内`；后台任务不写会话文件时 mtime 很旧，因此被误判。
- **修复（纯 client）**：`inject` 增加 `sessions` + `uiSession` + `uiSession.sessionStatus`；Panel 通过 slot 标准 prop `useSessionStatus(s => s)` 读取 DSH 的权威状态表
  （与会话列表/workspace tree 同一来源：Host Session list baselines + `api-session/status` events），并在渲染 tiles 前用 `status.running ?? summary.running` 覆盖 host 的 mtime 推断；
  同时用 `useSessions` 读 `projectionsBySession[parent].values.subagentCatalog`，若有 running 的子智能体，也把父会话视为「运行中」（对齐列表的 `runningSubagentCount > 0`）。
  running=true 时也补 `live=true`（保持 LIVE 芯片）。没有该状态值时仍回退原 host `s.running`。未改 host，无需重启。
- 测试：新增 6 项 PASS（status true 覆盖 host false→「运行中」；status false 覆盖旧 mtime true；无 hook 回退 host 值；running 子智能体→父会话运行中；summary.running 回退），加上之前 26 项渲染测试共 32 项全 PASS。
- 兼容性：依赖 DSH 提供 `uiSession.sessionStatus`（DSH NEXT 2.0.29-next 实测）；旧 DSH Desktop 2.0.18 未验证。

## 1.3.1 — 2026-12-27（切回系统监测秒开：上次快照缓存 + host stale-while-revalidate）

- **现象**：长时间停留其他会话后再切回「系统监测」，每次 Panel 重挂载都从 `snap=null` 开始，要等 1s 左右才出数据。
- **Client（panelCache）**：模块级保存最近一次成功 snapshot 与 updatedAt；`useState` 初值取自缓存 → 切回立刻显示上次数据并标“更新于旧时间”，
  原 effect 仍立即 fetch 并更新缓存；首次打开仍显示「正在读取…」。模块在 Panel unmount 后仍存活，所以可跨切换保留。
- **Host（SWR 缓存，不再阻塞 snapshot）**：
  - `gpuMemMemo`（5s TTL）：`getGpuAdapterMemory()` 立即返回上次值，后台跑 PowerShell 刷新；首次无缓存返回 null（下次 poll 有值）。
  - `winAuxMemo`（60s TTL）：`getWindowsAux()` 同样立即返回上次 Win32_Battery/虚拟内存结果并后台刷新；只有缺 LHM 数据时才查询。
  - `sessionsMemo`：首次 await；之后 `readSessionsSWR(ctx)` 立刻返回上次结果，age≥500ms 时后台重新 `collectSessions`（慢文件系统扫描不再卡住请求）。
  - 插件注册路由时预热 GPU/aux/session 缓存（不 await）。
- **实测（修复前 → 修复后）**：首次 snapshot 612→27ms；5.5s GPU TTL 到期 266→49ms；61s aux TTL 到期 615→53ms。
- **测试**：Client 缓存 Hook 测试 9 PASS（首次 loading→fetch→卸载重挂直接显示上次标题/不 loading）；之前的 26 项自适应渲染测试仍全 PASS。
- PR #27094 的 tarball 已同步更新到 v1.3.1（fork 分支 push，CI 重跑）。

## 1.3.0 — 2026-12-27（跨硬件自适应：缺传感器时用同形替代内容，磁贴不再空白）

- **GPU / Intel 集显**
  - `GPU Core` 负载缺失时依次回退 `GPU Render/Compute` → `D3D 3D` → 其它 Load（排除 GPU Memory）；Intel 集显的 D3D 3D 可驱动圆环。
  - 功耗兼容 `GPU Power`（Intel）/ `GPU Package` / `GPU SoC`；温度缺失时同一 stat 列改显示「频率」（`Clocks/GPU Core`），第二行仍显示功耗。
  - 专用显存缺失（共享显存可用）时，两条 bar 改为「共享显存」+「系统内存」；正常独显仍为「专用显存」+「共享显存」。
- **内存**：无 DIMM 温度时底部改为「虚拟内存」用量（单进度条 + `已用 / 总量 GB`）；host 解析 LHM `/vram` 的 percent/usedGiB/availGiB，
  缺失时回退 Windows `Win32_OperatingSystem` 的虚拟内存。没有虚拟内存数据则回退「内存占用」（已用/总量）。
- **风扇 → 电源/电池/用电**：无风扇转速时沿用同一 2 列限高行布局显示电池与功耗：电池电量、充电/放电功率、电池电压/温度、预计续航，
  以及 CPU 功耗、GPU 功耗、合计功耗（`CPU+GPU`，非整机功耗）。host 新增 LHM `/battery` 解析（Charge Level / Charge Rate / Discharge Rate / Voltage / Temperature / 容量）
  与 Windows `Win32_Battery` 回退（电量/状态/剩余时间/设计电压）。
- 正常有风扇/DIMM 温度/专用显存的机器优先显示原内容，布局和其它磁贴不变。

## 1.2.1 — 2026-12-27（修复长时间未打开后的加载空态闪“没有会话”）

- **加载空态修复**：`Panel` 初次挂载时 `snap === null`，以前 `sessions.list` 被当成真实空列表，直接显示「没有会话」/「暂无模型统计数据」；
  冷缓存时 host 首次 snapshot 需约 766ms，所以重新点开「系统监测」会看到空态。现在无 snapshot 时显示「正在读取会话…」/「正在读取模型统计…」，
  系统区仍显示「正在读取…」，收到首个响应后才显示真实空态。
- **请求健壮性**：`fetch` 加 12s `AbortController` 超时；请求不重入（慢请求不会被下一次 interval 打断/覆盖）；失败时若已有上次 snapshot 则继续显示并标注
  「显示的是上次数据，正在自动重试」，初次失败显示「请求失败：…（正在自动重试…）」。
- **回到页面立即刷新**：`document.visibilitychange` + `window.focus` 变为可见时立即 `load()`；窗口隐藏时暂停轮询，避免后台无谓请求。
- 版本 1.2.1；界面布局/数据接口/其余功能与 1.2.0 相同。

## 1.2.0 — 2026-12-26（更名为 dsh-sysmon-plus + 首次发布到 GitHub）

- **改名为 `dsh-sysmon-plus`**：npm 上 `dsh-sysmon@0.1.1` 已被另一个悬浮监视插件占用，DSH 插件市场也已有
  `AKS1st/dsh-sysmon`、`Panda-myj/dsh-sysmon` 等同名条目。本版把包名、仓库名改成 `dsh-sysmon-plus`，
  仓库：<https://github.com/OceanWHO/dsh-sysmon-plus>，不再与旧名冲突。
- 同步改名：`package.json.name`、`dsh.plugin.json`（name/entry）、`cordis.patch.yml`（id/name）、
  `client.js`/`index.js` 的 API 路由 `/api/dsh-sysmon-plus/snapshot`、`/api/dsh-sysmon-plus/temps`，
  客户端 slot/panel id `dsh-sysmon-plus` / `dsh-sysmon-plus-temp`，日志前缀与 README/docs/install.ps1。
  旧安装（`dsh-sysmon`）需要先 remove 再装新包；`DSH_SYSMON_LHM_URL` / `DSH_SYSMON_REPO` 环境变量名保留不变。
- `install.ps1` 默认仓库改为 GitHub `OceanWHO/dsh-sysmon-plus`；一键命令改为
  `irm https://raw.githubusercontent.com/OceanWHO/dsh-sysmon-plus/main/install.ps1 | iex`（并给出 jsDelivr 备用）。
- 本版无界面/功能改动（沿用 1.1.4 的排版/颜色/风扇行为）。

## 1.1.4 — 2026-12-26（下排文字中心对齐硬盘条 + 风扇排序/限行防高度抖动）

- **视觉中心对齐**：`.sysmon-net-grid` / `.sysmon-fan-grid` 的顶部偏移从 20.4px 改成 **14.7px**
  （= 硬盘进度条中心 23.4 − 文字行中心 8.7；文字行高 17.4，进度条 6px + 上方 17.4 + gap3）。
  这样不再只是 top=top，而是**每一行的垂直中心 = 硬盘进度条中心**：
  harness n6-wide `fan centers=[842,842,872,872]`、`net centers` 相同、`diskBar centers=[842,872]`。
- **风扇排序**：新增 `orderFans()` —— **CPU 风扇 → GPU 风扇 → 其他系统风扇**（其他按名称数字自然排序）。
  LHM 只有 `Fan #1..#7`，没有 CPU/系统标签：名字含 CPU 的优先，否则取转速最高的非 GPU 风扇作为 CPU 风扇
  （本机 = Fan #1，2360 rpm / 控速 80%，显示为「CPU 风扇」）；GPU 风扇来自 `gpuFan` 且去重。
- **行数按高度调整 + 高度不再突跳**：新增 `.sysmon-fan-fit`（relative, flex:1）包裹**绝对定位**的 `.sysmon-fan-grid`
  （top:14.7px; bottom:0）→ 风扇行数不再撑大磁贴自动高度，下排由硬盘/网络定高（稳定 118px）。
  `FanTile` 用 ResizeObserver 量 fit 高度：`rowsFit=floor((h-14.7+4+1.5)/30.4)`，容量 `rowsFit×2`（本机 4），
  只渲染排好序的前 N 个，不够位置的不显示（title 提示「共 N 个在转，按磁贴高度显示前 M 个」）。
  模拟 GPU Fan=1000rpm：显示 `CPU 风扇 | GPU Fan | Fan #2 | Fan #6`（Fan #7 隐藏），`sysMinH` 仍 118、`sysClip=0`、行中心仍对齐；
  GPU 风扇消失时回 4 个风扇（CPU 风扇 | Fan #2 | Fan #6 | Fan #7）高度不变。
- harness：复刻 `orderFans`、`.sysmon-fan-fit` 结构、按 `fit.clientHeight` 切片与 `alignCenters` 诊断；16 场景 `sysClip=0`。

## 1.1.3 — 2026-12-26（下排行对齐硬盘进度条行 + 仪表填充统一琥珀色）

- **下排行对齐改到硬盘「进度条行」**：`.sysmon-fan-grid` / `.sysmon-net-grid` 增加 `padding-top:20.4px`
  （= 硬盘盘名行高 17.4px + gap 3px，`box-sizing:border-box`）。于是宽屏下风扇/网络第 1 行 top = 第 1 块硬盘进度条 top，
  第 2 行 top = 第 2 块硬盘进度条 top。harness（n6-wide）：`fan=[833,833,864,864]`、`net=[833,833,864,864]`、
  `diskTop=[813,843]`、`diskBar=[833,864]` —— 完全命中。下排内容因此高约 20px（`sysMinH` 104→124；5 风扇 134→154 左右），
  上排仍用 `1fr` 占剩余高度、`cqh` 圆环自动适配。
- **仪表填充统一颜色**：新增 `METER_COLOR = 'var(--dsw-alias-state-warn-primary,#f59e0b)'`（当前主题实测 #F59E0B，
  即 1.1.2 截图里内存环形条高负载时的橙色）。Ring 默认填充、Bar 默认填充、DIMM 温度条填充、CPU 色块基色全部改用它；
  CPU 色块仍按 `loadDepth` 与轨道色 `color-mix` 显示浓淡。不再按 `heatColor` 的 80/95 阈值给仪表填充变橙/红
  （`heatColor` 仍用于 ≥80°C 的温度文字告警色）。
- harness：16 场景 `sysClip=0`；4 风扇宽屏 `sysMinH=124`，模拟 5 风扇时 `sysMinH≈154` 仍无裁切；会话磁贴布局未受影响。

## 1.1.2 — 2026-12-26（系统磁贴：色块负载 + GPU 双显存条 + 动态行高 + 底部行对齐）

- **CPU 核心负载色块**：从「细条」改为等尺寸矩形色块（24 个），颜色深度按负载率非线性映射（`loadDepth`：0%→6%，100%→100%，
  `pow(p,0.55)`；不追求精确，10–20% 也看得出深浅），悬浮仍显示「核心 N · xx%」。
- **内存底栏**：标签「内存条」→「**内存条温度**」。
- **GPU 双显存进度条**：原来的单条「显存」拆为并排两条 —— **专用显存**（LHM `GPU Memory Used/Total`）与
  **共享显存**（Windows 性能计数器 `Win32_PerfFormattedData_GPUPerformanceCounters_GPUAdapterMemory.SharedUsage`，
  上限 = 系统内存一半）。各显示 `已用/总量 GB` + 独立轨道；数值悬浮显示百分比明细。共享数据由宿主新增的
  `readGpuAdapterMemory()`（PowerShell CIM，5s 缓存）附加到 `system.gpu.sharedUsedMB / sharedTotalMB`；
  原先每次快照都直接返回，首次含 PowerShell 启动 ~585ms，缓存命中 ~19ms。非 Windows / 取不到时显示 `—` 与空轨道。
- **动态行高**：宽屏系统网格改为 `grid-template-rows: minmax(150px,1fr) auto` —— 下排（风扇/硬盘/网络）按内容取高
  （当前 ~104px），余下高度给上排 CPU/内存/GPU（同一行仍由 grid 保证等高）。上排磁贴的 `.sysmon-tile-body` 设为
  `container-type:size`，Ring 新增 `fluid` 模式：`width:clamp(56px,62cqh,112px)`、数字 `clamp(14px,15cqh,26px)`，
  圆环随上排变高自动放大（宽屏实测约 108px，原来固定 62px）。窄屏断点保持原 3 行/6 行布局（行高仍 ≥140）。
- **下排行对齐**：风扇网格、网络网格统一 `grid-auto-rows:26.4px; row-gap:4px; align-items:start` —— 与硬盘每块盘的
  「名称行 17.4px + gap3 + 条 6px = 26.4px」同节拍：风扇/网络的第 1 行顶 = 硬盘 #1 名称行顶，第 2 行顶 = 硬盘 #2 名称行顶。
  网络从 3 行改为 **2 列 × 2 行**：`↓下载 | ↑上传` / `利用率 | 累计`（累计 = downloadedGB + uploadedGB，原来没显示的
  累计数据顺便用上）；标签统一 secondary 色 + 固定箭头列宽，数字右对齐。
- harness：gen.mjs 同步 fluid Ring / 双 GPU 条 / 网络 2×2 / CPU 色深；sysClip 诊断扩展到检查所有后代 bottom 与
  body scrollHeight。16 场景重新扫描：`sysClip=0`，宽屏 `sysMinH=104`（下排收缩）、`sysMaxH`（上排）正常，会话磁贴未受影响。

## 1.1.1 — 2026-12-26（系统资源磁贴底部控件对齐 + 下排字号统一）

- **CPU 磁贴底部**：新增与 GPU「显存」进度条等宽等高的底栏 —— 左「核心」/右「最高 xx%」+ 一排 **24 个矩形色块**（每核一块），
  颜色深浅按该核负载率 `color-mix` 混入（0% → 6% 着色，100% → 满色），悬浮提示显示「核心 N · xx%」。无核心数据时显示灰色占位块。
- **内存磁贴底部**：新增同样高度的底栏 —— 左「内存条」/右「各条温度（26.5°C · 26°C · …）」+ **每条内存一个进度条**
  （4 条 = 4 个 `.sysmon-dimm-track`，填充 = 温度/100，颜色 heatColor，悬浮显示 DIMM 名 + 温度）；无 DIMM 数据时显示灰色占位条。
  三块上排磁贴（CPU/内存/GPU）现在底部结构完全一致（label 行 + 6px 轨道）。
- **下排（风扇/硬盘/网络）统一**：字号统一 12px（原来 11 / 11.5 / 12 各不相同）；全部从磁贴标题下方左上角开始排列
  （网络原来垂直居中，现与风扇/硬盘一致）；网络改为 3 行统一结构（↓下载 / ↑上传 / 利用率），值右对齐、利用率不再用 15px 大字；
  标签统一 secondary 色。
- **高度护栏**：系统网格行高下限 140px（原 0/118）；`.sysmon-system-sec` 最小高宽屏 320px、≤900 480px、≤620 940px，
  避免新增底栏后窗口变矮时压扁重叠。harness 16 场景 `sysClip=0`、`sysMinH≥141`、会话磁贴 `lastRowVisibleAll/footVisibleAll` 仍全 OK。

## 1.1.0 — 2026-12-26（合并 dsh-temp-monitor 顶部温度条）

- **会话标题栏温度条并入 dsh-sysmon-plus**：原 `dsh-temp-monitor` 插件整段功能搬进来，安装 dsh-sysmon-plus 即可，不用再装两个插件。
  - 客户端新增 `TempChip`，注册到 `conversation.session.header.actions`（id `dsh-sysmon-plus-temp`，order 3），
    显示 `🌡 31°C 0.6% · GPU 52°C 0.7%` 样式的紧凑芯片；≥80°C 橙、≥95°C 红。
  - 悬浮提示保留原版明细：CPU 最高/平均/负载/功耗、GPU 型号/负载/显存/功耗、内存已用/总量/DIMM 最高、
    硬盘最高温度、各风扇 rpm。
  - 宿主新增轻量路由 `GET /api/dsh-sysmon-plus/temps`（仅温度/负载/功耗/风扇，字段兼容旧的 `/api/dsh-temp/sample`），
    抽出了公共的 `fetchSystem()`；`/api/dsh-sysmon-plus/snapshot` 行为不变。
  - 数据仍来自 LibreHardwareMonitor `127.0.0.1:8085/data.json`（`DSH_SYSMON_LHM_URL` 可改）；不可用时芯片显示 `🌡 —`，
    悬浮提示说明原因；sysmon 页面同款 LHM 不可用提示。
- **迁移**：升级到 1.1.0 后请卸载旧 `dsh-temp-monitor`（否则会同时出现两个温度芯片）；其源码目录保留作参考。
- **已验证环境**：DSH NEXT 2.0.29-next（kernel 0.3.0-rc.3，profile `desktop`）——安装、重启、芯片显示、slot 注册；
  DSH Desktop 2.0.18（web profile）沿用同一 slot API（原 temp-monitor 就在那里工作），本轮未在旧版上复测。

## 1.0.3 — 2026-12-26（会话磁贴排版细化）

- **标题 + 工作区合并为一行**：新增 `.sysmon-stile-headline`（标题占满剩余宽度，工作区靠右、`max-width:46%`，均单行省略），
  省掉原来独立的工作区行，把空间让给下方指标；悬浮提示仍含完整标题/工作目录/模型。
- **指标排版统一、更宽松**：标签与数值统一 **12px**（标签 11→12px、颜色改为 secondary），行高 **1.4 → 1.5**，
  指标行间距 **1px → 2px**；消除「大小不一、行距过小、拥挤」。
- **模型名回归一致排列**：去掉 1.0.2 的 `.sysmon-metric-wide` 左对齐特例，模型行与上下文/模型用时/Token/费用一样
  「标签左、数值右」、同字号同色；`min-height:190px` + `align-content:safe center` 仍保证模型行不被裁。
- **模型汇总磁贴**：`占总费用%` 从脚注移到顶部右侧（与「N 个会话」同一行），去掉脚注行，6 行指标也能放进 190px；
  状态 11.5→12px、短 ID 10.5→11px、底部时间 11→11.5px，字号层级更统一。
- harness 15 个场景（容器 903/899/809/749/494、高 700/650、1/2/4/5/6 块 + 模型视图）全部
  `lastRowVisibleAll=true`、`footVisibleAll=true`、无横向溢出。

## 1.0.2 — 2026-12-26（磁贴文字布局 + 缩放重绘性能）

**会话磁贴文字布局**
- 标题改为**单行省略**（完整标题进 `title` 悬浮提示），不再占 2 行；工作区保持单行省略。
- 磁贴间距收紧（padding 10/13、gap 4、指标行高 1.4、行间距 1），5 行指标 + 底部状态不再挤出模型行。
- 「模型」行改为整行宽、值左对齐（`.sysmon-metric-wide`），长模型名（如 `OpenVINO/Qwen3-8B-int4-cw-ov`）可完整显示。
- 宽屏磁贴 `min-height:190px` + `align-content:safe center`：窗口变矮时磁贴不压扁、模型行不被裁；
  空间不足时磁贴区出现纵向滚动（`safe` 保证溢出不往顶部跑、可滚动到）。
- **≤900px 改为整页滚动**（不再限制会话区内部滚动）：2 列 3 行 6 块按内容高度完整展示，页面整体滚动；
  ≤620px 同样整页滚动。实测 912×831 真实窗口不再出现「第二行磁贴被滚动窗截断」。

**缩放 / 重绘性能**
- 呼吸灯不再用 `box-shadow` 关键帧（每帧重算 `color-mix` + 重绘整块磁贴）；改为伪元素 `::after` 的
  `opacity` 动画（可走合成层）+ `will-change:opacity`，视觉一致。
- 磁贴阴影从 2 层减为 1 层（`0 1px 2px rgba(0,0,0,.04)`），悬停阴影从 `0 3px 10px` 减为 `0 2px 6px`，减少缩放时的栅格化/重绘量。
- 磁贴加 `contain:layout paint`（只加在磁贴上；**不要**加在 `.sysmon-stiles` 等滚动链容器上——实测会吞掉溢出导致无法滚动）。
- 会话/模型/系统磁贴全部 `React.memo`；`groupModels` 用 `useMemo` 保持引用稳定；系统磁贴直接传 `sys.cpu/ram/...` 引用；
  避免 DSH 主区域重渲染（如窗口缩放）时整页重算、重绘。
- 容器查询保留（实测 160 次连续缩放布局总耗时仅 0.07–0.1s，样式重算次数比 1.0.0 的 `@media` 更少，不是卡顿主因）。

## 1.0.1 — 2026-12-26（响应式布局优化）

- **会话磁贴不足 6 块时自动居中**：会话活动/模型汇总从「固定 3 列 × 2 行 grid」改为 `flex-wrap` 居中布局。
  - 6 块仍为 3 列 × 2 行等尺寸；4 块 → 3+1（末行居中）；5 块 → 3+2（末行居中）；3 块 → 1 行居中；2/1 块 → 水平 + 垂直居中。
  - 宽屏（内容宽 > 900px）保持原高度（每行 1/2 容器高，max-height 470px）；磁贴尺寸与 1.0.0 完全一致。
- **断点改为容器查询**：`@container (max-width: 900px / 620px)`，按 `.sysmon-page` 的**内容宽度**判断，而不是视口宽度。
  - 解决 DSH 侧栏占宽导致 `@media` 误判：窗口还不窄时维持 3 列被挤、右列磁贴内容被裁/页面横向滚动。
  - 内容宽 ≤900px → 2 列（磁贴自适应高度、磁贴区可纵向滚动、不重叠）；≤620px → 单列整页滚动。
  - 950px 视口（内容宽 914px）实测 3 列；800px 视口（内容宽 749px）实测 2 列、无横向溢出。
- **不再重叠**：旧版 ≤1000px 时 3 行 `1fr` 行高小于磁贴 `min-height:150px` 会互相覆盖；现窄屏磁贴按内容高度排布。
- **窄屏单列**：会话区不再限制在 230px 内部滚动，6 块磁贴依次展开、由页面整体滚动。
- 运行环境要求：Chromium ≥105（容器查询）；DSH Desktop 2.0.18 自带 Chromium 满足，且 `color-mix` 早已在使用。

## 1.0.0 — 2026-12-26（首次归档）

首个整理归档版本，包含 2026-12-25 一整天的迭代成果：

- **基础**：侧边栏「系统监测」入口（自动化任务下方，order 41）+ 主页面；宿主路由 `GET /api/dsh-sysmon-plus/snapshot`。
- **会话活动**：2 行 × 3 列等尺寸圆角磁贴，整体居中；每块显示状态（运行中/在线/空闲）、短 ID、标题、工作区、
  上下文（已用/窗口）、模型用时、Token、费用、模型名、最近活动时间、LIVE。
- **排序**：活跃时间（默认）、上下文长度、模型用时、Token 用量、费用，全部降序。
- **点击跳转**：磁贴点击（Enter/Space 亦可）走 `uiWorkspace.openSession(sessionId)` 切到对应会话。
- **呼吸灯**：running 磁贴绿色内阴影（inset）向内呼吸 + 状态点脉动。
- **模型汇总视图**：排序下拉右侧「模型汇总」按钮 → 每模型一块磁贴（会话数、上下文、模型用时、Token、费用、
  费用占比、最大 TPS、平均 TPS）；点「会话活动」标题切回。TPS 来自 `sessionStats.decodeTokens/decodeMs`。
- **系统资源**：2 行 × 3 列等尺寸磁贴 —— CPU（负载环/温度/功耗/核数）、内存（负载环/已用/空闲）、GPU（负载环/温度/功耗/显存条）、
  风扇、硬盘（温度/已用%/条）、**网络**（最活跃网卡 ↓上传/↑下载 + 利用率，来自 LHM NIC 传感器）。
- **刷新间隔**：1/2/5/10 秒可选（默认 2s）+ 立即刷新 + 更新于时间。
- **响应式**：≤1000px 2 列、≤640px 单列，行高下限 118px 防止压扁重叠。
- **配色**：主题令牌 `--dsw-alias-*` + 径向渐变染色磁贴 + 细边框 + 软阴影（参考 dsh-system-monitor）。
- **数据源**：放弃会挂死的 `sessionQuery.filterSessions([])`，改读 `session_projcache` 投影缓存 +
  `workspace.json` + `sessions/` mtime + `ctx.get('sessions')` 内存 store；费用直接用 `costUsage.totals.cost` × ledger 汇率。
- **健壮性**：投影缓存 1.5s memo，接口 0.02–0.07s；LHM 4s 超时降级（`system.ok=false`）。
- **配套运维**：纯 ASCII VBS（WMI 启动、无窗口、脱离 DSH Job）重启 + `maximize-dsh.ps1` 重启后自动最大化窗口；文档见 README。
