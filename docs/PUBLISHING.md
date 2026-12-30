# 发布与上架（维护者）

- 仓库：<https://github.com/OceanWHO/dsh-sysmon-plus>
- 当前版本：**1.3.2**（2026-12-30）
- 发布账号：`OceanWHO`（已在本机 `gh auth login`，active account）
- 仓库为公开仓库，默认分支 `main`。

> 1.2.0 改名原因：npm `dsh-sysmon@0.1.1` 已被另一个系统监视插件占用；DSH 插件市场里也有 `AKS1st/dsh-sysmon`、
> `Panda-myj/dsh-sysmon` 等同名条目。所以从本版起包名/仓库名都用 **`dsh-sysmon-plus`**。
> 旧的 `dsh-sysmon` 包不要再发布/安装（同一 profile 里两者会冲突）。

## 1. 日常更新流程

```powershell
# 1) 改 index.js / client.js 后自检
node --check index.js
node --check client.js

# 2) 升版本并写 CHANGELOG（package.json / dsh.plugin.json 同步）
# 3) 本地验证
dsh plugin --profile desktop add file:C:/Users/<你>/.dsh/dsh-sysmon-plus-<ver>.tgz

# 4) 提交 + tag + push（本机 gh 已登录 OceanWHO）
git add -A
git commit -m "dsh-sysmon-plus v<ver>: <说明>"
git tag -a v<ver> -m "dsh-sysmon-plus <ver>"
git push origin main
git push origin v<ver>
```

发 GitHub Release（可选：上传 Release 用 tgz；`npm pack` 会按 `package.json.files` 打包）：

```powershell
npm pack                                         # 生成 dsh-sysmon-plus-<ver>.tgz
gh release create v<ver> .\dsh-sysmon-plus-<ver>.tgz `
  --repo OceanWHO/dsh-sysmon-plus `
  --title "dsh-sysmon-plus v<ver>" --notes-file RELEASE_NOTES.md
```

## 2. 上架 DSH 插件市场（awesome-dsh-plugin）

DSH NEXT 内置「插件市场」的数据来自 **<https://awesome-dsh-plugin.com>**，源仓库是
**<https://github.com/awesome-dsh-plugin/awesome-dsh-plugin>**。市场本身不接投稿，**唯一入口**是：
向该仓库提一个只新增 `data/plugins/OceanWHO__dsh-sysmon-plus.yml` 的 PR。

> **状态（2026-12-30）：已上架。** 原始 PR [#27094](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/27094) 已于 2026-12-27T19:50:33Z 由 fkysly 合并（merge commit `4ad7165f…`；合并时 tarball = v1.3.1）。合并后维护者追加了标准 HTTP route admission disclosure 到 en/zh description（`engines.dsh` undeclared）。
> 因 main 上 tarball 仍停在 v1.3.1，2026-12-30 开了后续 PR [#28159](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/28159)，只把 tarball 改为 v1.3.2（保留维护者 description）。CI 状态见 §2.3。

### 2.1 前置清单

- [x] 公开 GitHub 仓库：<https://github.com/OceanWHO/dsh-sysmon-plus>
- [x] `package.json` 有 `dsh.bundle.patch`（`dsh.client.platform = web` 也在）；`cordis.patch.yml` 存在
- [x] 真实可用的代码（不是占位仓库）
- [x] 公开截图只用 `docs/demo-*.png`（虚构演示数据；不要放真实本机截图）
- [x] GitHub 仓库 `dsh-plugin` topic（已加）
- [x] 仓库创建满 1 天（2026-12-26 创建）
- [x] PR [#27094](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/27094) 已提交并合并（2026-12-27T19:50:33Z；merge commit `4ad7165f…`）
- [x] 后续 PR [#28159](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/28159)：只把 tarball v1.3.1 → v1.3.2（保留维护者 description；CI 见 §2.3）

### 2.2 条目文件

Fork + 新分支后，在 fork 的 `data/plugins/` 新增一个文件：`OceanWHO__dsh-sysmon-plus.yml`（不要手改两份 README）。**当前 main 的条目 + 维护者追加的 disclosure；后续 PR #28159 只把 tarball 改为 v1.3.2**：

```yaml
url: https://github.com/OceanWHO/dsh-sysmon-plus
name: OceanWHO/dsh-sysmon-plus
category: ui
description:
  en: 'DSH monitoring dashboard with session activity tiles, per-model throughput (TPS), LibreHardwareMonitor system sensors (CPU, GPU, memory, fans, disks, network), and a session-header temperature chip. Note: registers HTTP routes without DSH route admission.'
  zh: DSH 系统与项目监测页：会话活动磁贴、按模型的吞吐（TPS）统计、LibreHardwareMonitor 系统传感器（CPU、GPU、内存、风扇、硬盘、网络）以及会话标题栏温度条。注：注册了未接入 DSH 路由准入的 HTTP 路由。
tarball: https://github.com/OceanWHO/dsh-sysmon-plus/releases/download/v1.3.2/dsh-sysmon-plus-1.3.2.tgz
```

可选字段：用了 `tarball`（main 当前为 v1.3.1；PR #28159 改为 v1.3.2，仍钉 tag）。`icon` 未提供（市场回退作者头像）。维护者追加的 description 说明保留（`engines.dsh` 未声明，注册了未接入 DSH 路由准入的 HTTP 路由 / registers HTTP routes without DSH route admission）。

- `description.en` 必填：**单行、以句号结尾、写实**，英文里若含 `: ` 要整行加引号；
- `category` 用官方目录里已有的 `ui`（最接近：界面/看板类；也可争论 `usage`，但 UI 是最直观的）；
- `tarball` 必须是 GitHub Release 托管的 `.tgz`；本仓库是纯 ESM 无构建步骤，不加 tarball 也能从源码安装；
- 一个 PR 最多 3 条；请只改自己这一个新增文件，别动别人的条目。

### 2.3 提 PR 的命令（示例）

```powershell
gh repo fork awesome-dsh-plugin/awesome-dsh-plugin --clone=true --remote=false
cd awesome-dsh-plugin
git switch -c add-oceanwho-dsh-sysmon-plus
# 写入 data/plugins/OceanWHO__dsh-sysmon-plus.yml（上面的 YAML）
git add data/plugins/OceanWHO__dsh-sysmon-plus.yml
git commit -m "Add OceanWHO/dsh-sysmon-plus"
git push -u origin add-oceanwho-dsh-sysmon-plus
gh pr create --repo awesome-dsh-plugin/awesome-dsh-plugin --title "Add OceanWHO/dsh-sysmon-plus" --body-file ../pr-body.md
```

可直接用 `npm ci; node scripts/generate-readme.mjs` 在本机跑同一套条目校验（不需要提交生成的 README）。
PR 合并后 awesome-dsh-plugin 网站会自动重建，内置插件市场的目录随之更新，**不需要再向 DSH 单独申请**。

**提交与合并记录（2026-12-27）**：fork `OceanWHO/awesome-dsh-plugin`，分支 `add-oceanwho-dsh-sysmon-plus`，基于 upstream main `24352479…`。PR **#27094**：commit `68771790…` 新增 `data/plugins/OceanWHO__dsh-sysmon-plus.yml`，后续 commit `2ea7e09…` 将 tarball 更新到 v1.3.1。**2026-12-27T19:50:33Z 被 fkysly 合并**（merge commit `4ad7165f306f130b90ec8c222d8c1e29b4140388`）。维护者合并后追加 disclosure：en/zh description 注明 “registers HTTP routes without DSH route admission / 注册了未接入 DSH 路由准入的 HTTP 路由”（`engines.dsh` undeclared）。

**2026-12-30 后续更新（v1.3.2）**：合并后 main 的 tarball 仍为 v1.3.1。PR **#28159** <https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/28159>，分支 `update-oceanwho-dsh-sysmon-plus-1.3.2`（基于当时 main `48602f4e…`），commit `58d0a9e21c6b0b7664c2b2f89952cd2dd58971fb` **只改 tarball** v1.3.1 → v1.3.2；实现改动是 v1.3.2 会话真实 running 状态；完整保留维护者追加的 description。PR 当前 OPEN/MERGEABLE、mergeState CLEAN；`check` CI **COMPLETED / SUCCESS**（2026-12-30）。合并后网站/catalog 自动更新。

### 2.4 审核看点

- 源码是否真的做了描述里写的事（会话磁贴、模型 TPS、LHM 传感器、温度芯片、`install.ps1` 自动 LHM）；
- 分类是否贴合；是否和现有条目重复（已避免原名冲突；插件本身比已有悬浮小窗功能更全）；
- 源码有无混淆 / 凭据外传 / 异常安装行为（`install.ps1` 需要 UAC 下载 LHM，README 已写清楚，不会有隐藏行为）。

## 3. 本机与归档

- 作者本机的开发源、历史归档、真实本机截图都不随仓库发布（保留在各维护者的本机；不要把 HANDOFF 或真实截图提进来）。
- 仓库根就是本目录；公共演示截图是 `docs/demo-sessions.png`、`docs/demo-models.png`，说明见 [SCREENSHOTS.md](SCREENSHOTS.md)。
- 本地验证：从旧包 `dsh-sysmon` 卸载后，再安装 `dsh-sysmon-plus` 的 tgz；重启 DSH NEXT 后应看到「系统监测」和标题栏温度条。
- 1.2.0 的改名只改了包名/清单/路由/slot id；`DSH_SYSMON_LHM_URL`、`DSH_SYSMON_REPO` 环境变量名不变。
