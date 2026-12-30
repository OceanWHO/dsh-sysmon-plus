# dsh-sysmon-plus — DSH 系统与项目监测

DeepSeek Harness（DSH）的本地监测插件。在侧边栏新增「系统监测」页：上半部是 **会话活动磁贴**（状态、上下文、用时、Token、费用、模型），
可切换 **模型汇总**（费用占比、最大/平均 TPS）；下半部是 **系统资源 2×3 磁贴**（CPU、内存、GPU、风扇、硬盘、网络）。
同时把温度芯片 `🌡 31°C 0.6% · GPU 52°C 0.7%` 加到会话标题栏右侧。

> **1.2.0 起更名为 `dsh-sysmon-plus`**（原 `dsh-sysmon`，因 npm 与 DSH 插件市场已有同名插件）；仓库：<https://github.com/OceanWHO/dsh-sysmon-plus>。

![系统监测页面（虚构演示数据）](docs/demo-sessions.png)

![模型汇总（虚构演示数据）](docs/demo-models.png)

> 以上截图为 **DEMO 演示数据**（会话名、工作区、模型名、硬件名称、费用等全部是虚构占位），不是真实用户截图。
> 详见 [docs/SCREENSHOTS.md](docs/SCREENSHOTS.md)。

## 亮点

- **会话活动**：2 行 × 3 列磁贴；运行中状态呼吸灯；可按活跃时间 / 上下文 / 模型用时 / Token / 费用排序；点击磁贴跳转会话。
- **真实运行状态（1.3.2）**：会话的「运行中」优先取 DSH 的 `uiSession.sessionStatus.running`（与会话列表动态指示同源）——执行后台任务时也正确显示「运行中」，不再只靠文件 mtime 推断；运行中的子智能体（runningSubagentCount>0）也会计入父会话活跃。
- **模型汇总**：按模型汇总 Token、费用、上下文、模型用时，并计算 **最大 TPS / 平均 TPS**。
- **系统资源**：CPU（负载、温度、功耗、每核负载色块）、内存（已用/空闲 + 每条 DIMM 温度条）、
  GPU（温度、功耗、**专用显存 + 共享显存** 两条进度条）、风扇（CPU 风扇→GPU 风扇→系统风扇）、
  硬盘（温度、已用 %）、网络（↓下载 / ↑上传 / 利用率 / 累计）。
- **跨硬件自适应（1.3.0）**：默认数据缺失时用同形内容补位——没有 DIMM 温度 → 内存底部改显示**虚拟内存用量**；
  没有风扇转速 → 风扇磁贴变为**电源/电池 + CPU/GPU 功耗**（沿用同样的 2 列行布局）；Intel 集显没有专用显存 → 共享显存 + **系统内存**，
  温度缺失 → 同一行改显示**频率**；兼容 LHM 的 `GPU Power`、`D3D 3D` 等不同传感器命名。
- **会话标题栏温度条**：CPU / GPU / RAM / NVMe / 风扇的紧凑汇总（原 `dsh-temp-monitor` 已合并进来）。
- **全中文界面**、主题适配（浅色 / 深色主题令牌 + 容器查询响应式）、无额外 npm 运行时依赖。

## 一键安装（Windows）

已在 **DSH NEXT 2.0.29-next（kernel 0.3.0-rc.3，desktop profile）** 实测；需要 Windows 10/11 x64、PowerShell 5.1+、Git。

把下面一行发到 DSH 会话里让 DSH 执行（或直接在 DSH 自带终端里运行）：

```powershell
irm https://raw.githubusercontent.com/OceanWHO/dsh-sysmon-plus/main/install.ps1 | iex
```

> GitHub 访问慢时可用 jsDelivr CDN 取同一脚本：`irm https://cdn.jsdelivr.net/gh/OceanWHO/dsh-sysmon-plus@main/install.ps1 | iex`
> 安装脚本默认从 `https://github.com/OceanWHO/dsh-sysmon-plus.git` 安装插件；镜像或改名时可用 `$env:DSH_SYSMON_REPO='<仓库 URL>'` 覆盖。

这一条命令会**自动完成 LHM 软件 + 本插件**的全部安装：

1. **LibreHardwareMonitor（LHM）**
   - 若 `http://127.0.0.1:8085/data.json` 已可用，直接复用现有的 LHM，不重复安装；
   - 否则复用已有安装（计划任务 / 进程 / 常见目录），仍找不到就下载官方 **v0.9.6** zip（校验 SHA-256）
     解压到 `%LOCALAPPDATA%\Programs\LibreHardwareMonitor`，并写入 Web + 托盘配置：
     `127.0.0.1:8085`、Web 服务器开启、`authenticationEnabled=false`；
     **`startMinMenuItem=true`（启动最小化）、`minTrayMenuItem=true`（最小化到系统托盘）、`minCloseMenuItem=true`（关闭时最小化到托盘）**；
   - 注册名为 `LibreHardwareMonitor` 的 **登录时自动启动、最高权限** 计划任务并立即启动：以后登录 Windows 后 LHM
     会以最高权限自动在**系统托盘**里运行（不弹主窗口），Web 服务保持在线；
     创建计划任务需要管理员权限，脚本会自动弹 **一次 UAC** 提权（取消则退出，可重跑同一命令）。
2. **dsh-sysmon-plus 插件**
   - 用当前 DSH profile 的 CLI 安装/升级：`dsh plugin --profile desktop add git+https://github.com/OceanWHO/dsh-sysmon-plus.git`
     （DSH 环境里已有 `DSH_NODE_EXECUTABLE` / `DSH_INSTALL_DIR` 时直接走 `desktop-cli.js`，不要把 `dsh` 手动加进 PATH）；
   - 如果脚本是在 **git clone 的仓库目录** 里运行（`.\install.ps1`），会直接用本地仓库路径作为插件源。
3. 最后等待 LHM Web 可用并打印结果。**首次安装后，若左侧栏没有「系统监测」入口，退出并重启 DSH NEXT 一次**
   （DSH NEXT 的 host 代码在启动时加载；客户端 UI 通常会热更新）。

安装完成后：
- LHM 数据：<http://127.0.0.1:8085/data.json>
- DSH 左侧栏：**系统监测**
- 需要重新装 / 修时，重复同一条命令即可（幂等；会复用健康的 LHM）。

更多参数（`-SkipLhm`、`-SkipPlugin`、`-DshProfile web`、`-LhmDir`、`-LhmZip`、`-Port`、`-NoAutostart`、`-NoStart`、`-DryRun` 等）
和手动安装步骤见 [docs/INSTALL.md](docs/INSTALL.md)。

### LHM 的开机自启与系统托盘（install.ps1 自动设置）

- 计划任务 **`LibreHardwareMonitor`**：登录（AtLogOn）时触发、当前用户 Interactive、**RunLevel Highest**、动作是
  `…\LibreHardwareMonitor.exe`，注册后立即 `Start-ScheduledTask`。
- `LibreHardwareMonitor.config` 里写入：`startMinMenuItem=true`（Start Minimized）、`minTrayMenuItem=true`（Minimize To Tray）、
  `minCloseMenuItem=true`（Minimize On Close）。
- 效果：登录 Windows 后 LHM **自动在系统托盘运行**（不弹主窗口），关掉主窗口也只是收回到托盘，Web 服务一直在；
  真要退出请用托盘图标右键 → Exit（退出后系统磁贴和温度芯片会读不到数据）。
- 确认：

  ```powershell
  Get-ScheduledTask -TaskName LibreHardwareMonitor | Select-Object TaskName, State   # 应为 Running
  Get-Process LibreHardwareMonitor | Select-Object Id, MainWindowTitle             # 压缩后台运行（主窗口标题为空）
  ```

  Windows 11 的托盘图标在右下角 `^` 展开区里。如果不是 Running 或看不到图标，重新运行 `install.ps1`（如 `.\install.ps1 -SkipPlugin`）。
- 每次运行 `install.ps1`（不带 `-SkipLhm`）都会**检查并补齐**这套设置，即使 LHM 已健康在运行：
  - `LibreHardwareMonitor.config` 缺少或不一致 → 重写（三项托盘设置 + Web 设置）；
  - 计划任务缺失 / 被禁用 / 指向别的 exe → 重新注册（AtLogOn + Highest + Interactive）；
  - 如果改写了配置且 LHM 正在运行 → 自动重启 LHM 让托盘设置生效（需要管理员，可能再弹一次 UAC）。
- `-NoAutostart` 不注册计划任务；`-NoStart` 只写配置、不启动/重启 LHM。
- 也可直接打开 LHM → Options，手动勾选 Start Minimized / Minimize To Tray / Minimize On Close（手动计划任务见 [docs/INSTALL.md](docs/INSTALL.md) 第 4.1 节；LHM 自带 “Run On Windows Startup” 不能提权，读不到传感器，不推荐）。

### 没有 LHM 手动操作？

不需要。上面的单条命令覆盖：下载 LHM、校验、解压、Web 配置、开机自启、启动、安装插件。
如果公司网络访问 GitHub 慢，可先把 `LibreHardwareMonitor.zip` 下载到本机，再运行：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -LhmZip D:\Downloads\LibreHardwareMonitor.zip
```

（在 clone 仓库目录下运行时；或手动放 LHM 后用 `-SkipLhm` 只装插件。）

## 使用

1. 左侧栏点 **系统监测**。
2. 顶部 **刷新间隔**（1 / 2 / 5 / 10 秒）、**立即刷新**；「会话活动」下拉可排序，右侧按钮切换「模型汇总」。
3. 点会话磁贴可跳回该会话；鼠标悬浮系统磁贴可看更详细数值，包括专用 / 共享显存、每条 DIMM、各风扇等。
4. 会话标题栏的 `🌡 …` 芯片约 3 秒刷新一次，悬浮显示明细。

## 数据来源

| 数据 | 来源 |
|---|---|
| 会话活动 / 模型汇总 | DSH 本机会话与 `sessionStats` 投影 / 会话文件 mtime（只读） |
| CPU、内存、GPU 专用显存、硬盘、风扇、网络 | LibreHardwareMonitor 的 `http://127.0.0.1:8085/data.json` |
| GPU 共享显存 | Windows 性能计数器 `Win32_PerfFormattedData_GPUPerformanceCounters_GPUAdapterMemory.SharedUsage`（PowerShell CIM，5s 缓存；上限 = 系统内存一半） |

- 插件是**纯本地**的：不发送任何遥测 / 外网请求；只监听 DSH 自带的本地 Web 服务路由
  `GET /api/dsh-sysmon-plus/snapshot` 与 `GET /api/dsh-sysmon-plus/temps`。
- LHM Web 只监听 `127.0.0.1`，`authenticationEnabled=false`（仅本机可访问）。
- 想换成其他 LHM 地址：设置环境变量 `DSH_SYSMON_LHM_URL`（默认 `http://127.0.0.1:8085/data.json`）。
- 若要完全离线：LHM 下载可用 `-LhmZip`；插件可从克隆的仓库安装，不需要访问 npm。

## 兼容性

| 环境 | Profile | 状态 |
|---|---|---|
| DSH NEXT 2.0.29-next · kernel 0.3.0-rc.3 | `desktop` | **1.3.2 实机验证**（本文主要目标） |
| DSH Desktop 2.0.18 · kernel 0.2.1-rc.2 | `web` | 1.0.3 时完整验证；1.1.x 沿用同一 slot API，未在旧版复测；1.3.2 起依赖 `uiSession.sessionStatus`，旧版未验证 |

- 插件是 ESM（`"type":"module"`），无额外 npm 依赖；使用原生 `fetch`、`node:child_process`（仅 Windows 共享显存）。
- 布局用了 CSS 容器查询 / `color-mix` / `cqh`，需要较新的 Chromium（DSH NEXT 2.0.29 自带满足）。

## 隐私与发布用截图

- 仓库里的截图均为 **演示数据**：会话标题 / 工作区 / 模型名称 / 费用 / Token 数值 / 显卡 / 硬盘 / 网卡名称都经过虚构替换或脱敏，
  不包含任何真实会话名、工作区路径、账号、机器名或费用信息（见 [docs/SCREENSHOTS.md](docs/SCREENSHOTS.md)）。
- 请勿在 Issue 里贴未脱敏的截图；若需报 bug，可贴 `HANDOFF`-style 的数值或自己先给名称打码。

## 目录

```
dsh-sysmon-plus/
├─ index.js              Host 端：读取会话统计 + LHM 抓取 + 共享显存计数器 + 两条 HTTP 路由
├─ client.js             DSH Web 客户端：注册「系统监测」页面 + 会话标题栏温度条
├─ cordis.patch.yml      DSH bundle 注入
├─ dsh.plugin.json       插件管理器展示用元数据
├─ package.json          npm 包描述（dsh.bundle / dsh.client）
├─ install.ps1           Windows 一键安装：LHM + 插件
├─ docs/                 安装 / 截图 / 发布说明
├─ CHANGELOG.md          版本历史（当前 1.3.2）
└─ LICENSE               MIT（LHM 是独立的 MPL-2.0 项目，本仓库不打包 LHM 二进制）
```

## 开发 / 自检

```powershell
node --check index.js
node --check client.js
```

本地开发可把仓库目录直接装到 DSH profile：

```powershell
dsh plugin --profile desktop add file:C:/path/to/dsh-sysmon-plus
```

改了 `index.js`（宿主）后需要重启 DSH 才能生效；只改 `client.js` 时插件重装/热重载即可。
布局回归用仓库外部（未随仓库发布）的 harness + 截图检查，详细说明见 [docs/INSTALL.md](docs/INSTALL.md) 与 [CHANGELOG.md](CHANGELOG.md)。

## 故障排查

| 现象 | 处理 |
|---|---|
| 左侧栏没有「系统监测」 | 安装/升级 host 后重启一次 DSH NEXT；确认 `dsh plugin --profile desktop list` 里有 `dsh-sysmon-plus` |
| 系统磁贴为空 / 温度芯片 `🌡 —` | 打开 <http://127.0.0.1:8085/data.json> 应返回 JSON。没有 → 重新运行 `install.ps1 -SkipPlugin` 或检查计划任务 `LibreHardwareMonitor` 是否在运行 |
| GPU「共享显存」是 `—` | 该值来自 Windows 性能计数器（PowerShell CIM），在非 Windows / 精简系统可能不可用；专用显存仍正常 |
| 风扇数量/排序 | 排序固定为 CPU 风扇 → GPU 风扇 → 其它系统风扇；行数按磁贴高度（本机 2 行 4 个）自动计算，多出的隐藏。LHM 只给 `Fan #N`，没有 CPU 标签，所以把转速最高的非 GPU 风扇推断为 CPU 风扇（本机是 Fan #1） |
| 首次安装后页面样式是旧的 | DSH NEXT 可能只热更新了客户端，重启 DSH NEXT 让 `index.js` 也重新加载 |

更完整的排查 / 卸载 / 参数见 [docs/INSTALL.md](docs/INSTALL.md)。

## 卸载

```powershell
# 只卸载插件（保留 LHM）：
dsh plugin --profile desktop remove dsh-sysmon-plus

# 连 LHM 一起清（可选）：
Stop-ScheduledTask -TaskName LibreHardwareMonitor -ErrorAction SilentlyContinue
Unregister-ScheduledTask -TaskName LibreHardwareMonitor -Confirm:$false
Remove-Item "$env:LOCALAPPDATA\Programs\LibreHardwareMonitor" -Recurse -Force
```

（卸载后重启 DSH NEXT；如果是用旧版 DSH Desktop，把 `desktop` 换成 `web`。）

## 更新日志

见 [CHANGELOG.md](CHANGELOG.md)。当前 **1.3.2**（2026-12-30）：**真实运行状态**——会话「运行中」改用 DSH 权威 `uiSession.sessionStatus.running`，后台任务进行中不再误判为空闲；纯 Client 改动，热更新即可。此前 1.3.1：切回系统监测秒开（快照缓存 + host SWR）；1.3.0：**跨硬件自适应**——无 DIMM 温度显示虚拟内存、无风扇显示电源/电池与 CPU/GPU 功耗、
Intel 集显用频率/共享显存/系统内存补位（传感器不足时磁贴不再空白）。此前 1.2.1：修复长时间未打开后的加载空态；
1.2.0：更名为 **dsh-sysmon-plus** 并发布到 GitHub。

## License

插件代码： [MIT](LICENSE)。  
LibreHardwareMonitor 是独立的第三方开源项目（MPL-2.0），安装脚本只从其官方 GitHub Releases 下载，不随本仓库分发。
