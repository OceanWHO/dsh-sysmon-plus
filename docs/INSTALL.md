# 安装、升级与卸载

## 1. 一键安装（推荐）

前置：Windows 10/11 x64、PowerShell 5.1+、已安装并能运行的 DSH NEXT，以及 `git` 命令（安装插件时从仓库拉取）。

在 **DSH 的会话终端**里运行（这里已经带齐 `DSH_NODE_EXECUTABLE` / `DSH_INSTALL_DIR` / `DSH_PROFILE`）：

```powershell
irm https://raw.githubusercontent.com/OceanWHO/dsh-sysmon-plus/main/install.ps1 | iex
```

GitHub 访问慢时可改用 jsDelivr 的同一脚本：

```powershell
irm https://cdn.jsdelivr.net/gh/OceanWHO/dsh-sysmon-plus@main/install.ps1 | iex
```

或者先 clone 再运行（脚本会直接用本地仓库作为插件源，不依赖 `DSH_SYSMON_REPO`）：

```powershell
git clone https://github.com/OceanWHO/dsh-sysmon-plus.git
cd dsh-sysmon-plus
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1
```

### 脚本会做什么

1. 打印当前诊断：DSH profile、LHM 端口、LHM Web 状态、发现已有的 LHM 目录、是否管理员。
2. **LHM**
   - `http://127.0.0.1:<Port>/data.json` 已经可用 → 跳过下载/安装，但**仍会检查并补齐自启 + 托盘设置**（配置/任务都 OK 时不会重启 LHM）。
   - 否则：使用已找到的自带安装（计划任务动作、运行中进程、常见目录）；找不到则：
     - 下载 `https://github.com/LibreHardwareMonitor/LibreHardwareMonitor/releases/download/v0.9.6/LibreHardwareMonitor.zip`
       到 `%TEMP%`；
     - 对 0.9.6 校验 SHA-256 `086D9F1B…C001`（官方资产值）；
     - 解压到 `%LOCALAPPDATA%\Programs\LibreHardwareMonitor`（也可用 `-LhmDir` 指定）；
     - 写入 `LibreHardwareMonitor.config`：`runWebServerMenuItem=true`、`listenerIp=127.0.0.1`、`listenerPort=<Port>`、
       `authenticationEnabled=false`、`startMinMenuItem=true`（启动最小化）、`minTrayMenuItem=true`（最小化到托盘）、
       `minCloseMenuItem=true`（关闭时最小化到托盘）。
   - 每次都会检查计划任务 `LibreHardwareMonitor`：不存在、被禁用或指向别的 exe → 重新注册 **AtLogOn、Highest、Interactive**；
   - 如果重写了 config 且 LHM 正在运行 → 自动重启 LHM 让托盘设置生效；否则未在运行时启动它（优先 `Start-ScheduledTask`），最多等 40 秒直到 `/data.json` 返回 200。
3. **dsh-sysmon-plus 插件**
   - 通过 `DSH_NODE_EXECUTABLE`（`DSH NEXT.exe`，设置 `ELECTRON_RUN_AS_NODE=1`）运行
     `$env:DSH_INSTALL_DIR\lib\desktop-cli.js plugin --profile <profile> add <spec>`；
   - 如果没有 DSH 环境变量则尝试 `dsh` 命令或已知安装路径；
   - `<spec>`：在 clone 目录运行时是 `file:<仓库目录>`；否则是 `git+<Repo>.git`（`-PluginSource` 可显式指定）。
4. 输出结论与后续提示。

### 权限

- 下载/解压 LHM 到用户目录不需要管理员。
- **注册 Highest 的登录计划任务需要管理员**：若当前不是管理员且确实需要装/起 LHM，脚本会用 `Start-Process ... -Verb RunAs`
  重新拉起自己，Windows 会弹一次 UAC，点“是”即可。
- 如果 LHM 已经健康、托盘配置已 OK 且计划任务存在并指向它 → 脚本不需要提权，也不会重启 LHM。
- 只要需要补写配置/注册任务/启动 LHM（包括 LHM 健康但配置缺托盘项的情况）→ 会弹一次 UAC 提权；提权后若 config 有变更会重启 LHM。
- 取消 UAC 后退出；重新运行同一条命令即可。也可以手动先以管理员打开 PowerShell 再运行。

### LHM 的开机自启与系统托盘（`install.ps1` 自动设置）

每次运行 `install.ps1`（不带 `-SkipLhm`，**即使 LHM 已在运行**）都会检查并补齐这三件事：

1. **写入托盘配置**（`<LhmDir>\LibreHardwareMonitor.config`）：
   - `startMinMenuItem=true` → **Start Minimized**（启动时最小化）
   - `minTrayMenuItem=true` → **Minimize To Tray**（最小化到系统托盘）
   - `minCloseMenuItem=true` → **Minimize On Close**（关闭窗口时最小化到托盘，不退出）
   - 同时还有 `runWebServerMenuItem=true`、`listenerIp=127.0.0.1`、`listenerPort=<Port>`、`authenticationEnabled=false`
2. **注册登录计划任务** `LibreHardwareMonitor`：AtLogOn 触发、当前用户 Interactive、**RunLevel Highest**，动作是 `…\LibreHardwareMonitor.exe`（工作目录 = LHM 目录）。
3. **立即启动**（`Start-ScheduledTask`），并最多等 40 秒直到 `http://127.0.0.1:<Port>/data.json` 返回 200。

效果：

- 每次登录 Windows，LHM 都以最高权限在**系统托盘**里自动运行（**不弹主窗口**）；Windows 11 在右下角 `^` 展开区看图。
- 关闭 LHM 主窗口 = 收回到托盘，Web 服务仍在线；真正退出请在托盘图标右键 → Exit（退出后系统磁贴和温度芯片会显示 `—`）。
- 任务管理器/命令行能看到 `LibreHardwareMonitor.exe` 在运行，主窗口标题为空、`MainWindowHandle=0` 即为托盘态。

确认：

```powershell
Get-ScheduledTask -TaskName LibreHardwareMonitor | Select-Object TaskName, State   # 应为 Running
Get-Process LibreHardwareMonitor | Select-Object Id, MainWindowTitle
Select-String "$env:LOCALAPPDATA\Programs\LibreHardwareMonitor\LibreHardwareMonitor.config" -Pattern 'startMinMenuItem|minTrayMenuItem|minCloseMenuItem'
```

若状态不是 Running / 没有托盘图标 / 配置不对：重新运行 `install.ps1`（例如 `.\install.ps1 -SkipPlugin`）即可重新写配置并注册、启动任务。

注意事项：

- `-NoAutostart` 不会注册计划任务；`-NoStart` 只写配置、不启动/重启 LHM。
- **已有健康 LHM 也会被检查并补齐**：`LibreHardwareMonitor.config` 缺项或不一致 → 重写；计划任务缺失/被禁用/指向别的 exe → 重新注册；
  配置被改写且 LHM 在运行时 → 重启 LHM 应用设置（因此可能再弹一次 UAC）。
- 如果因为权限/环境原因不想自动处理：也可以手动在 LHM 的 Options 里勾选 Start Minimized / Minimize To Tray / Minimize On Close，并按第 4.1 节建最高权限登录任务。
- 不建议用 LHM 自带的 “Run On Windows Startup”：它开机时不提权，读不到传感器（温度/风扇缺失）。
- LHM 必须以管理员（Highest）运行；否则部分传感器不会出现。

### 装完后

- 如果左侧栏没有「系统监测」：**退出并重启 DSH NEXT 一次**。DSH NEXT 的 host `index.js` 在启动时加载（首次安装必定要重启一次）；
  `client.js` 的 UI 通常会热重载。
- 图标出现后点开，应看到会话活动与系统资源磁贴；会话标题栏出现 `🌡 …` 芯片。
- 验证 LHM：`curl.exe -s http://127.0.0.1:8085/data.json | Select-Object -First 1`（应为 JSON）。

## 2. 参数

| 参数 | 默认 | 说明 |
|---|---|---|
| `-DshProfile` | `$env:DSH_PROFILE` 或 `desktop` | 安装到哪个 DSH profile；旧版 DSH Desktop 用 `web` |
| `-Repo` | 脚本内 `$DefaultRepo` 或 `$env:DSH_SYSMON_REPO` | 仓库 URL（http/https）；脚本自动转成 `git+…git` |
| `-PluginSource` | — | 直接指定 pnpm spec（`file:…tgz`、`git+https://…` 等） |
| `-SkipLhm` | — | 只装插件，不碰 LHM |
| `-SkipPlugin` | — | 只装/修 LHM |
| `-LhmDir <dir>` | `%LOCALAPPDATA%\Programs\LibreHardwareMonitor` | 明确指定 LHM 目录（给了它就只认这个目录，不回落检测） |
| `-LhmZip <file>` | 自动下载 | 用本地已下载的官方 zip |
| `-LhmVersion` | `0.9.6` | 其他版本不会做 SHA 校验 |
| `-Port` | `8085` | LHM Web 端口（插件默认也读 8085；改端口需同时设置 `DSH_SYSMON_LHM_URL`） |
| `-NoAutostart` | — | 不注册登录计划任务（临时试用） |
| `-NoStart` | — | 不启动 LHM（只下载/解压/写配置，用于测试） |
| `-NoElevate` | — | 不自动弹 UAC；没有管理员权限时某些步骤会失去 |
| `-DryRun` | — | 只打印将要做什么，不改任何东西 |

示例：

```powershell
# 已自己装好 LHM，只装/升级插件
.\install.ps1 -SkipLhm

# 已有 LHM zip、离线装 LHM（管理员）
.\install.ps1 -SkipPlugin -LhmZip D:\Downloads\LibreHardwareMonitor.zip

# 安装旧版 DSH Desktop（web profile）
.\install.ps1 -SkipLhm -DshProfile web

# 只看计划
.\install.ps1 -DryRun
```

## 3. 升级

- 重新运行同一条一键命令即可（幂等：健康的 LHM 会被复用，不会重复安装）。
- 对于 `git+` 来源的依赖，pnpm 可能认为 lockfile 未变而打印 `Already up to date`。要拉到最新 commit：

  ```powershell
  dsh plugin --profile desktop update dsh-sysmon-plus
  # 或先移除再装：
  dsh plugin --profile desktop remove dsh-sysmon-plus
  dsh plugin --profile desktop add git+https://github.com/OceanWHO/dsh-sysmon-plus.git
  ```

- 升级后重启 DSH NEXT 一次（host 代码）。

## 4. 手动安装（备选）

### 4.1 手动装 LHM

1. 从官方 Releases 下载 `LibreHardwareMonitor.zip`（v0.9.6）：<https://github.com/LibreHardwareMonitor/LibreHardwareMonitor/releases>
2. 解压到 `%LOCALAPPDATA%\Programs\LibreHardwareMonitor`（或任意目录）。
3. 在同一目录建 `LibreHardwareMonitor.config`（内容见 `install.ps1` 的 `Write-LhmConfig`），至少设置：
   `runWebServerMenuItem=true`、`listenerIp=127.0.0.1`、`listenerPort=8085`、`authenticationEnabled=false`、`startMinMenuItem=true`。
4. 运行 `LibreHardwareMonitor.exe`（需要管理员权限才能读全部传感器），确认 <http://127.0.0.1:8085/data.json> 有 JSON。
5. 若要开机自启：任务计划程序 → 创建任务 `LibreHardwareMonitor` → 登录时触发 → 最高权限运行 → 程序即该 exe。

### 4.2 手动装插件

- 从 GitHub/Gitee Release 下载 `dsh-sysmon-plus-1.2.1.tgz` 后：

  ```powershell
  dsh plugin --profile desktop add file:C:/Users/<你>/.dsh/dsh-sysmon-plus-1.2.1.tgz
  ```

- 或直接装 git 仓库：

  ```powershell
  dsh plugin --profile desktop add git+https://github.com/OceanWHO/dsh-sysmon-plus.git
  ```

- 旧版 DSH Desktop 把 `desktop` 换成 `web`。

## 5. 卸载

```powershell
# 1) 卸载插件
dsh plugin --profile desktop remove dsh-sysmon-plus

# 2) 可选：去掉 LHM 自启 / 结束进程 / 删除程序目录
Stop-ScheduledTask -TaskName LibreHardwareMonitor -ErrorAction SilentlyContinue
Unregister-ScheduledTask -TaskName LibreHardwareMonitor -Confirm:$false
Get-Process LibreHardwareMonitor -ErrorAction SilentlyContinue | Stop-Process -Force
# 若使用默认安装路径：
Remove-Item "$env:LOCALAPPDATA\Programs\LibreHardwareMonitor" -Recurse -Force
```

之后重启 DSH NEXT。用 `install.ps1 -SkipLhm` 重新安装插件时不会重建 LHM 自启；需要开机自启时重新运行完整安装脚本。

## 6. 故障排查

| 现象 | 原因 / 处理 |
|---|---|
| 安装说找不到 DSH CLI | 在 DSH 终端会话内运行（`DSH_NODE_EXECUTABLE`/`DSH_INSTALL_DIR` 需存在）；不要在普通 PowerShell 里空跑。仍不行可手动 `dsh plugin ... add <spec>` |
| 安装打印 `LHM web not available` | 检查 8085 端口有没有程序占用；以管理员重新运行 `install.ps1 -SkipPlugin`；任务计划程序里 `LibreHardwareMonitor` 是否 Running；打开 LHM 窗口看是否有权限错误 |
| DSH 左侧栏仍无入口 | 重启 DSH NEXT（host 需重新加载）；确认 `%USERPROFILE%\.dsh\profiles\desktop\package.json` 的 dependencies 有 `dsh-sysmon-plus` |
| 系统磁贴全空、温度 `🌡 —` | `/data.json` 没回来：LHM 没跑或被关；重新运行安装脚本（它检测到不健康会复用已有安装并启动） |
| 共享显存 `—` | 非 Windows 或 CIM 性能计数器不可用；不影响专用显存 |
| 页面风格旧 / 没有新列 | DSH NEXT 可能只热更新了客户端；重启 DSH NEXT；确认 profile 里 `dsh-sysmon-plus` 的 `package.json` version 为 1.2.1 |
| 想从其他位置读 LHM | 设置环境变量 `DSH_SYSMON_LHM_URL=http://127.0.0.1:<port>/data.json` 后重启 DSH |
| UAC 取消 / 提权失败 | 用管理员 PowerShell 运行同一命令；或先手动装好 LHM 再 `install.ps1 -SkipLhm` |

日志：DSH NEXT `%USERPROFILE%\.dsh\logs\desktop-next.log`；LHM 自带日志在其目录或 Windows 事件查看器。

## 7. 开发自检

```powershell
node --check index.js
node --check client.js
```

布局验证（维护者本机）：使用 `tools/harness` 的静态 DOM harness（不在本仓库发布，随归档保留） +
真实/演示快照，在 Edge headless 下生成截图；检查 `sysClip=0`、`sysMinH`、`alignCenters` 等诊断。
本仓库中的 `docs/demo-*.png` 即由该 harness 用虚构演示快照生成（见 [SCREENSHOTS.md](SCREENSHOTS.md)）。
