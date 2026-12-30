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

> **状态（2026-12-27）：已提交 PR [#27094](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/27094)** — CI check **SUCCESS**、mergeState **CLEAN**，等待维护者审核/合并。
> 规则：GitHub 仓库创建满 **1 天**（本仓库 2026-12-26 创建），并有 `dsh-plugin` topic（已加）。

### 2.1 前置清单

- [x] 公开 GitHub 仓库：<https://github.com/OceanWHO/dsh-sysmon-plus>
- [x] `package.json` 有 `dsh.bundle.patch`（`dsh.client.platform = web` 也在）；`cordis.patch.yml` 存在
- [x] 真实可用的代码（不是占位仓库）
- [x] 公开截图只用 `docs/demo-*.png`（虚构演示数据；不要放真实本机截图）
- [x] GitHub 仓库 `dsh-plugin` topic（已加）
- [x] 仓库创建满 1 天（2026-12-26 创建）
- [x] PR [#27094](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/27094) 已提交（2026-12-27；CI SUCCESS / CLEAN）

### 2.2 条目文件

Fork + 新分支后，在 fork 的 `data/plugins/` 新增一个文件：`OceanWHO__dsh-sysmon-plus.yml`（不要手改两份 README）。**本次实际提交的条目**：

```yaml
url: https://github.com/OceanWHO/dsh-sysmon-plus
name: OceanWHO/dsh-sysmon-plus
category: ui
description:
  en: DSH monitoring dashboard with session activity tiles, per-model throughput (TPS), LibreHardwareMonitor system sensors (CPU, GPU, memory, fans, disks, network), and a session-header temperature chip.
  zh: DSH 系统与项目监测页：会话活动磁贴、按模型的吞吐（TPS）统计、LibreHardwareMonitor 系统传感器（CPU、GPU、内存、风扇、硬盘、网络）以及会话标题栏温度条。
tarball: https://github.com/OceanWHO/dsh-sysmon-plus/releases/download/v1.3.2/dsh-sysmon-plus-1.3.2.tgz
```

可选字段：本次用了 `tarball`（提交 PR 时固定 tag v1.3.0；发布 1.3.1 后已把 PR 分支内链接更新为 v1.3.1，仍钉 tag）；`icon` 未提供（市场回退作者头像）。以后若要加图标需要 GitHub 托管的 png/jpg/webp 直链。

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

**本次提交记录（2026-12-27）**：fork `OceanWHO/awesome-dsh-plugin`，分支 `add-oceanwho-dsh-sysmon-plus`；该分支基于 upstream main `24352479c91a24c27148a5713b40849c96124604`，commit `68771790ea4ef9377636fea4343cb60b5911efed` 只新增 1 个文件；PR **#27094** <https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/27094>，`check` CI **SUCCESS**、mergeable MERGEABLE、mergeState CLEAN，尚无 label——等待维护者审核合并。

**2026-12-27 晚更新（v1.3.1）**：发布 v1.3.1 后已将条目 tarball 链接更新为 v1.3.1（fork 分支新 commit `2ea7e09aee5fa145132f9a609430bda99480f84d`，仍只改 `data/plugins/OceanWHO__dsh-sysmon-plus.yml` 的 tarball URL）；PR 描述同步为 v1.3.1；重跑 `check` CI **SUCCESS**、mergeable MERGEABLE、mergeState **CLEAN**、无 label。PR head = `2ea7e09…`。

### 2.4 审核看点

- 源码是否真的做了描述里写的事（会话磁贴、模型 TPS、LHM 传感器、温度芯片、`install.ps1` 自动 LHM）；
- 分类是否贴合；是否和现有条目重复（已避免原名冲突；插件本身比已有悬浮小窗功能更全）；
- 源码有无混淆 / 凭据外传 / 异常安装行为（`install.ps1` 需要 UAC 下载 LHM，README 已写清楚，不会有隐藏行为）。

## 3. 本机与归档

- 作者本机的开发源、历史归档、真实本机截图都不随仓库发布（保留在各维护者的本机；不要把 HANDOFF 或真实截图提进来）。
- 仓库根就是本目录；公共演示截图是 `docs/demo-sessions.png`、`docs/demo-models.png`，说明见 [SCREENSHOTS.md](SCREENSHOTS.md)。
- 本地验证：从旧包 `dsh-sysmon` 卸载后，再安装 `dsh-sysmon-plus` 的 tgz；重启 DSH NEXT 后应看到「系统监测」和标题栏温度条。
- 1.2.0 的改名只改了包名/清单/路由/slot id；`DSH_SYSMON_LHM_URL`、`DSH_SYSMON_REPO` 环境变量名不变。
