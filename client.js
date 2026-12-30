/**
 * Client half of dsh-sysmon-plus — DSH 系统与项目监测.
 *
 * Layout (2026-12-25, v3):
 *   - Page header: title + refresh interval (1s min) + refresh-now + updated-at.
 *   - 会话活动 (top, larger): flex-wrap 3x2 equal tiles centred in the area;
 *     when fewer than 6 tiles the last row is centred automatically (1.0.1).
 *     Breakpoints are container queries on the page's real content width
 *     (900px -> 2 cols, 620px -> 1 col), so the expanded DSH sidebar no longer
 *     squeezes the 3-column layout; a sort selector sits next to the section
 *     title (活跃时间 / 上下文长度 / 模型用时 / Token 用量, all descending).
 *     Tile shows: status, title, workspace, last activity, context length,
 *     model time, token usage, model name; running tiles breathe.
 *   - 系统资源 (bottom, smaller): 2 rows x 3 cols of equal tiles —
 *     CPU / 内存 / GPU  /  风扇 / 硬盘 / 网络.
 *   - Visual language follows dsh-system-monitor: theme tokens (--dsw-alias-*),
 *     radial-gradient tinted tiles, hairline borders, soft shadows, rings/bars.
 */
window.__ModuleLoader__.load({
  id: 'dsh-sysmon-plus',
  factory: (require) => {
    const React = require('react');
    const h = React.createElement;

    const PANEL_ID = 'dsh-sysmon-plus';
    const API = '/api/dsh-sysmon-plus/snapshot';
    const INTERVALS = [1000, 2000, 5000, 10000];
    const DEFAULT_INTERVAL = 2000;
    const TILE_LIMIT = 6;

    // Last successful snapshot survives Panel unmount (switching to a conversation and back).
    // It lets the panel paint immediately on return; the effect below refreshes it in the background.
    let panelCache = null;

    const SORT_OPTIONS = [
      { key: 'activity', label: '活跃时间' },
      { key: 'context', label: '上下文长度' },
      { key: 'modelMs', label: '模型用时' },
      { key: 'tokens', label: 'Token 用量' },
      { key: 'cost', label: '费用' },
    ];

    const CSS = `
.sysmon-page{box-sizing:border-box;height:100%;overflow:auto;padding:14px 18px 16px;display:flex;flex-direction:column;gap:12px;color:var(--dsw-alias-label-primary,inherit);font-size:13px;line-height:1.45;background:radial-gradient(110% 55% at 50% -10%,color-mix(in srgb,var(--dsw-alias-brand-primary,#6b5cff) 8%,transparent),transparent 70%),var(--dsw-alias-bg-layer-1,transparent);container-type:inline-size;}
.sysmon-head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;flex:none;}
.sysmon-title{font-size:17px;font-weight:650;letter-spacing:.01em;display:flex;align-items:center;gap:8px;}
.sysmon-title-dot{width:8px;height:8px;border-radius:50%;background:var(--dsw-alias-brand-primary,#6b5cff);box-shadow:0 0 0 3px color-mix(in srgb,var(--dsw-alias-brand-primary,#6b5cff) 18%,transparent);flex:none;}
.sysmon-tools{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}
.sysmon-muted{color:var(--dsw-alias-label-tertiary,#888);font-size:12px;font-variant-numeric:tabular-nums;}
.sysmon-select,.sysmon-btn{height:28px;box-sizing:border-box;padding:0 9px;border-radius:var(--dsw-radius-md,8px);border:.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:var(--dsw-alias-bg-layer-2,transparent);color:inherit;font-size:12px;cursor:pointer;}
.sysmon-select:hover,.sysmon-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.12));}
.sysmon-select.sysmon-sort{height:24px;padding:0 6px;font-size:11.5px;}
.sysmon-notice{padding:8px 12px;border-radius:var(--dsw-radius-lg,10px);border:.5px solid color-mix(in srgb,var(--dsw-alias-state-warn-primary,#b45309) 40%,transparent);background:var(--dsw-alias-state-warn-tertiary,rgba(245,158,11,.08));color:var(--dsw-alias-state-warn-primary,#b45309);font-size:12px;flex:none;}
.sysmon-empty{padding:14px 12px;border-radius:14px;border:1px dashed var(--dsw-alias-border-l2,rgba(128,128,128,.28));color:var(--dsw-alias-label-tertiary,#888);font-size:12px;}
.sysmon-section{display:flex;flex-direction:column;gap:8px;min-height:0;}
.sysmon-sessions-sec{flex:1.45 1 0;min-height:230px;}
.sysmon-system-sec{flex:1 1 0;min-height:320px;}
.sysmon-sec-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap;flex:none;}
.sysmon-sec-head h3{margin:0;font-size:12px;font-weight:650;letter-spacing:.06em;text-transform:uppercase;color:var(--dsw-alias-label-secondary,#666);}

/* ---- 会话磁贴：3 列 x 2 行、整体居中；不足 6 块时末行自动居中（flex-wrap） ---- */
.sysmon-stiles-wrap{flex:1;min-height:0;display:flex;align-items:center;justify-content:center;overflow:auto;}
.sysmon-stiles{display:flex;flex-wrap:wrap;justify-content:center;align-content:safe center;gap:12px;width:100%;max-width:1040px;height:100%;max-height:470px;min-height:0;}
.sysmon-stile{box-sizing:border-box;flex:0 0 calc((100% - 24px) / 3);height:calc((100% - 12px) / 2);min-width:0;min-height:190px;cursor:pointer;outline:none;display:flex;flex-direction:column;gap:4px;padding:10px 13px;border:.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));border-radius:16px;background:var(--dsw-alias-bg-layer-1,transparent);box-shadow:0 1px 2px rgba(0,0,0,.04);position:relative;overflow:hidden;transition:border-color .16s ease;contain:layout paint;}
.sysmon-stile:hover{border-color:color-mix(in srgb,var(--dsw-alias-brand-primary,#6b5cff) 38%,var(--dsw-alias-border-l2,rgba(128,128,128,.28)));}
.sysmon-stile:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#6b5cff);outline-offset:2px;}
/* 呼吸灯：伪元素只动 opacity（可走合成层），不再每帧重算 color-mix 并重绘 box-shadow */
.sysmon-stile[data-state=running]::after{content:'';position:absolute;inset:0;border-radius:inherit;pointer-events:none;box-shadow:inset 0 0 18px 5px color-mix(in srgb,var(--dsw-alias-state-success-primary,#16a34a) 30%,transparent);opacity:0;animation:sysmon-breathe 2.4s ease-in-out infinite;will-change:opacity;}
@keyframes sysmon-breathe{0%,100%{opacity:0;}50%{opacity:1;}}
.sysmon-stile[data-state=running] .sysmon-dot{animation:sysmon-dotpulse 1.6s ease-in-out infinite;will-change:transform,opacity;}
@keyframes sysmon-dotpulse{0%,100%{opacity:1;transform:scale(1);}50%{opacity:.35;transform:scale(1.35);}}
.sysmon-stile-top{display:flex;align-items:center;justify-content:space-between;gap:8px;flex:none;min-width:0;}
.sysmon-stile-state{display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:600;flex:none;}
.sysmon-dot{width:7px;height:7px;border-radius:50%;flex:none;display:inline-block;}
.sysmon-stile-id{font-family:ui-monospace,Consolas,monospace;font-size:11px;color:var(--dsw-alias-label-tertiary,#888);flex:none;}
.sysmon-stile-meta{font-size:11.5px;color:var(--dsw-alias-label-tertiary,#888);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;text-align:right;}
/* 标题 + 工作区同一行：省出一行高度给下方指标；标题占满剩余宽度、工作区靠右 */
.sysmon-stile-headline{display:flex;align-items:baseline;gap:8px;min-width:0;flex:none;}
.sysmon-stile-title{font-size:14px;font-weight:600;line-height:1.35;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:none;min-width:0;}
.sysmon-stile-headline .sysmon-stile-title{flex:1 1 auto;}
.sysmon-stile-ws{font-size:12px;color:var(--dsw-alias-label-secondary,#666);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:none;min-width:0;}
.sysmon-stile-headline .sysmon-stile-ws{flex:0 1 auto;max-width:46%;}
.sysmon-stile-metrics{display:flex;flex-direction:column;gap:2px;margin-top:2px;flex:1;min-height:0;overflow:hidden;}
.sysmon-metric{display:flex;align-items:baseline;justify-content:space-between;gap:8px;font-size:12px;min-width:0;line-height:1.5;flex:none;}
.sysmon-metric-k{color:var(--dsw-alias-label-secondary,#666);white-space:nowrap;flex:none;font-size:12px;}
.sysmon-metric-v{font-variant-numeric:tabular-nums;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;text-align:right;font-size:12px;}
.sysmon-stile-foot{margin-top:auto;display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:11.5px;color:var(--dsw-alias-label-tertiary,#888);flex:none;}
.sysmon-chip{font-size:9.5px;font-weight:650;letter-spacing:.06em;padding:1px 6px;border-radius:999px;border:.5px solid currentColor;}

/* ---- 模型汇总视图：每个模型一块磁贴 + 视图切换 ---- */
.sysmon-modeltile{cursor:default;gap:4px;}
.sysmon-modeltile .sysmon-stile-title{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.sysmon-view-btn{height:24px;padding:0 10px;font-size:11.5px;}
.sysmon-view-btn.is-active{color:var(--dsw-alias-brand-primary,#6b5cff);border-color:color-mix(in srgb,var(--dsw-alias-brand-primary,#6b5cff) 45%,transparent);background:color-mix(in srgb,var(--dsw-alias-brand-primary,#6b5cff) 10%,transparent);}
.sysmon-sec-head h3.sysmon-tab{cursor:pointer;padding:2px 6px;margin:-2px -6px;border-radius:6px;transition:background .14s ease,color .14s ease;}
.sysmon-sec-head h3.sysmon-tab:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.12));}
.sysmon-sec-head h3.sysmon-tab.is-active{color:var(--dsw-alias-brand-primary,#6b5cff);}
.sysmon-sec-head h3.sysmon-tab:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#6b5cff);outline-offset:2px;}

/* ---- 系统磁贴：2 行 x 3 列、等尺寸、顶端对齐 ---- */
/* 宽屏：下排按内容取自动高度（内容少就矮），上排占用剩余高度；同一行高度由 grid 行保证一致 */
.sysmon-sgrid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));grid-template-rows:minmax(150px,1fr) auto;gap:12px;flex:1;min-height:0;}
.sysmon-tile{box-sizing:border-box;min-width:0;min-height:0;overflow:hidden;display:flex;flex-direction:column;gap:7px;padding:11px 13px;border:.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));border-radius:16px;background:var(--dsw-alias-bg-layer-1,transparent);box-shadow:0 1px 2px rgba(0,0,0,.04);transition:border-color .16s ease;contain:layout paint;}
.sysmon-tile:hover{border-color:color-mix(in srgb,var(--dsw-alias-brand-primary,#6b5cff) 32%,var(--dsw-alias-border-l2,rgba(128,128,128,.28)));box-shadow:0 2px 6px rgba(0,0,0,.05);}
.sysmon-tile-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;flex:none;min-width:0;}
.sysmon-tile-title{font-size:11px;font-weight:650;letter-spacing:.07em;text-transform:uppercase;color:var(--dsw-alias-label-secondary,#666);white-space:nowrap;flex:none;}
.sysmon-tile-sub{font-size:10.5px;color:var(--dsw-alias-label-tertiary,#888);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;}
.sysmon-tile-body{display:flex;align-items:center;gap:12px;flex:1;min-height:0;container-type:size;}
.sysmon-ring-wrap{position:relative;flex:none;display:flex;align-items:center;justify-content:center;}
.sysmon-ring-num{position:absolute;font-weight:650;font-variant-numeric:tabular-nums;letter-spacing:-.02em;}
/* 1.1.2：上排圆环随体区高度变大（cqh 相对 .sysmon-tile-body 的 size container） */
.sysmon-ring-fluid{width:clamp(56px,62cqh,112px)!important;height:auto!important;aspect-ratio:1/1;}
.sysmon-ring-fluid>svg{width:100%!important;height:100%!important;display:block;}
.sysmon-ring-num-fluid{font-size:clamp(14px,15cqh,26px)!important;}
.sysmon-stat-col{display:flex;flex-direction:column;gap:4px;min-width:0;flex:1;}
.sysmon-stat{display:flex;align-items:baseline;justify-content:space-between;gap:8px;font-size:12px;min-width:0;}
.sysmon-stat-k{color:var(--dsw-alias-label-tertiary,#888);white-space:nowrap;font-size:11px;}
.sysmon-stat-v{font-variant-numeric:tabular-nums;font-weight:600;white-space:nowrap;}
.sysmon-bar-row{display:flex;flex-direction:column;gap:4px;flex:none;}
.sysmon-bar-top{display:flex;align-items:baseline;justify-content:space-between;gap:8px;font-size:11px;min-width:0;}
.sysmon-track{height:6px;border-radius:999px;background:var(--dsw-alias-border-l2,rgba(128,128,128,.22));overflow:hidden;}
.sysmon-fill{height:100%;border-radius:999px;transition:width .4s cubic-bezier(.4,0,.2,1);}
/* CPU 底部：每核一个矩形色块（同 GPU 进度条轨道 6px 高） */
.sysmon-corebar{display:flex;gap:2px;width:100%;height:6px;min-width:0;}
.sysmon-coreblk{flex:1 1 0;min-width:0;height:6px;border-radius:2px;background:var(--dsw-alias-border-l2,rgba(128,128,128,.22));}
/* 内存底部：每条内存一个进度条（温差用填充长度 + 颜色表示） */
.sysmon-dimmbar{display:flex;gap:6px;width:100%;height:6px;min-width:0;}
.sysmon-dimm-track{flex:1 1 0;min-width:0;height:6px;border-radius:999px;background:var(--dsw-alias-border-l2,rgba(128,128,128,.22));overflow:hidden;}
.sysmon-dimm-fill{height:100%;border-radius:999px;}
/* 下排（风扇/硬盘/网络）：统一 12px 字号、统一从左上角开始排列 */
.sysmon-mini-list{display:flex;flex-direction:column;gap:4px;min-height:0;flex:1;overflow:hidden;justify-content:flex-start;}
/* 网络 2 列 x 2 行：行高/行距与硬盘一致（第 1 行顶=硬盘 #1 名称行，第 2 行顶=硬盘 #2 名称行） */
.sysmon-net-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-auto-rows:26.4px;gap:4px 10px;min-height:0;overflow:hidden;align-content:start;align-items:start;flex:1;padding-top:14.7px;box-sizing:border-box;}
.sysmon-net-cell{display:flex;align-items:baseline;justify-content:space-between;gap:6px;font-size:12px;line-height:1.45;white-space:nowrap;min-width:0;}
.sysmon-net-label{display:inline-flex;align-items:baseline;gap:4px;color:var(--dsw-alias-label-secondary,#666);font-size:12px;white-space:nowrap;flex:none;}
.sysmon-net-arrow{font-weight:700;width:12px;flex:none;text-align:center;}
.sysmon-net-val{font-variant-numeric:tabular-nums;font-weight:600;font-size:12px;white-space:nowrap;flex:none;}
/* GPU 底部：专用 / 共享 两条并排显存进度条（保持与 CPU/内存 底栏同高的 26px 结构） */
.sysmon-gpu-bars{display:flex;gap:14px;min-width:0;flex:none;}
.sysmon-gpubar{flex:1 1 0;min-width:0;display:flex;flex-direction:column;gap:4px;}
.sysmon-gpubar .sysmon-bar-top{gap:6px;}
.sysmon-gpubar .sysmon-stat-k{flex:none;}
.sysmon-gpubar .sysmon-stat-v{overflow:hidden;text-overflow:ellipsis;min-width:0;}
/* 风扇：网格绝对定位在同层容器里，不参与磁贴自动高度；行数由 JS 按实际可用高度计算，多出的不渲染。
   top:14.7px 使文字行垂直中心 = 硬盘进度条中心（17.4/2+3+3 = 23.4；行中心 8.7 → 23.4-8.7=14.7）。 */
.sysmon-fan-fit{position:relative;flex:1;min-height:0;min-width:0;}
.sysmon-fan-grid{position:absolute;left:0;right:0;top:14.7px;bottom:0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-auto-rows:26.4px;gap:4px 10px;overflow:hidden;align-content:start;align-items:start;}
.sysmon-fan{display:flex;align-items:baseline;justify-content:space-between;gap:6px;font-size:12px;line-height:1.45;min-width:0;}
.sysmon-fan-k{color:var(--dsw-alias-label-secondary,#666);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;font-size:12px;}
.sysmon-fan-v{font-variant-numeric:tabular-nums;font-weight:600;white-space:nowrap;flex:none;font-size:12px;}
.sysmon-disk-row{display:flex;flex-direction:column;gap:3px;min-width:0;}
.sysmon-disk-top{display:flex;align-items:baseline;justify-content:space-between;gap:8px;font-size:12px;line-height:1.45;min-width:0;}
.sysmon-disk-name{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;color:var(--dsw-alias-label-secondary,#666);font-size:12px;}
.sysmon-disk-meta{font-variant-numeric:tabular-nums;font-weight:600;white-space:nowrap;flex:none;font-size:12px;}

/* 断点按「页面真实内容宽度」判断（容器查询）而不是视口宽度：DSH 侧栏展开时会占掉一大块宽度，
   用 @media 会在窗口还不窄时误判成窄屏，导致 3 列磁贴被挤。容器 = .sysmon-page 的内容盒。 */
@container (max-width: 900px){
  /* 窄屏改为整页滚动：磁贴按内容高度完整展示，不再被会话区内部滚动窗截断 */
  .sysmon-sessions-sec{flex:0 0 auto;min-height:0;}
  .sysmon-stiles-wrap{flex:none;overflow:visible;align-items:flex-start;}
  .sysmon-stiles{height:auto;max-height:none;align-content:flex-start;}
  .sysmon-stile{flex-basis:calc((100% - 12px) / 2);height:auto;min-height:150px;}
  .sysmon-sgrid{grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:repeat(3,minmax(140px,1fr));}
  .sysmon-system-sec{flex:0 0 auto;min-height:480px;}
}
@container (max-width: 620px){
  .sysmon-sessions-sec{flex:0 0 auto;min-height:0;}
  .sysmon-stiles-wrap{flex:none;overflow:visible;}
  .sysmon-stile{flex-basis:100%;}
  .sysmon-sgrid{grid-template-columns:minmax(0,1fr);grid-template-rows:repeat(6,minmax(140px,1fr));}
  .sysmon-system-sec{flex:0 0 auto;min-height:940px;}
}
`;

    /* ---------- formatting helpers ---------- */

    function round1(v) { return Math.round(v * 10) / 10; }
    function fmtTemp(v) { return v === null || v === undefined || Number.isNaN(v) ? '—' : round1(v) + '°C'; }
    function fmtPct(v) { return v === null || v === undefined || Number.isNaN(v) ? '—' : round1(v) + '%'; }
    function fmtW(v) { return v === null || v === undefined || Number.isNaN(v) ? '—' : round1(v) + 'W'; }
    function fmtVolt(v) { return v === null || v === undefined || Number.isNaN(v) ? '—' : round1(v) + ' V'; }
    function fmtMHz(v) { return v === null || v === undefined || Number.isNaN(v) ? '—' : Math.round(v) + ' MHz'; }
    function fmtGB(v) { return v === null || v === undefined || Number.isNaN(v) ? '—' : round1(v) + ' GB'; }
    function fmtMB(v) { return v === null || v === undefined || Number.isNaN(v) ? '—' : round1(v / 1024) + ' GB'; }
    function fmtKBps(v) {
      if (v === null || v === undefined || Number.isNaN(v)) return '—';
      if (v >= 1024) return round1(v / 1024) + ' MB/s';
      return round1(v) + ' KB/s';
    }
    function fmtTokens(v) {
      if (v === null || v === undefined || Number.isNaN(v)) return '—';
      if (v >= 1e9) return round1(v / 1e9) + 'B';
      if (v >= 1e6) return round1(v / 1e6) + 'M';
      if (v >= 1e3) return round1(v / 1e3) + 'K';
      return String(Math.round(v));
    }
    function fmtDuration(ms) {
      if (ms === null || ms === undefined || Number.isNaN(ms)) return '—';
      const s = Math.round(ms / 1000);
      if (s < 60) return s + 's';
      const m = Math.floor(s / 60);
      if (m < 60) return m + 'm ' + (s % 60) + 's';
      const hh = Math.floor(m / 60);
      return hh + 'h ' + (m % 60) + 'm';
    }
    function relTime(sec) {
      if (sec === null || sec === undefined) return '—';
      if (sec < 5) return '刚刚';
      if (sec < 60) return sec + ' 秒前';
      if (sec < 3600) return Math.floor(sec / 60) + ' 分钟前';
      if (sec < 86400) return Math.floor(sec / 3600) + ' 小时前';
      return Math.floor(sec / 86400) + ' 天前';
    }
    function clampPct(v) { return v === null || v === undefined || Number.isNaN(v) ? 0 : Math.max(0, Math.min(100, v)); }
    function heatColor(v) {
      if (v === null || v === undefined || Number.isNaN(v)) return 'var(--dsw-alias-brand-primary,#6b5cff)';
      if (v >= 95) return 'var(--dsw-alias-state-error-primary,#dc2626)';
      if (v >= 80) return 'var(--dsw-alias-state-warn-primary,#d97706)';
      return 'var(--dsw-alias-brand-primary,#6b5cff)';
    }
    /** 1.1.2: CPU 色块按负载率取非线性「颜色深度」（不追求精确；让 10–20% 也有可见深浅）。0%→6%，100%→100%。 */
    function loadDepth(v) {
      const p = clampPct(v) / 100;
      return Math.round(Math.max(0.06, Math.pow(p, 0.55)) * 100);
    }
    /** 1.1.3: 系统区所有仪表填充统一色（与内存环形条当时的琥珀色相同：主题 warn primary = #f59e0b）。 */
    const METER_COLOR = 'var(--dsw-alias-state-warn-primary,#f59e0b)';
    function sortValue(s, key) {
      if (key === 'context') return s.contextTokens || 0;
      if (key === 'modelMs') return s.modelMs || 0;
      if (key === 'tokens') return s.tokens || 0;
      if (key === 'cost') return s.cost || 0;
      return s.lastActivity || 0;
    }
    function fmtTps(v) {
      if (v === null || v === undefined || Number.isNaN(v)) return '—';
      return v >= 100 ? String(Math.round(v)) : String(Math.round(v * 10) / 10);
    }
    function fmtCost(usd, rate, symbol) {
      if (usd === null || usd === undefined || Number.isNaN(usd)) return '—';
      const v = usd * (rate || 7.2);
      return (symbol || '¥') + (v >= 100 ? v.toFixed(1) : v.toFixed(2));
    }

    /* ---------- presentational atoms ---------- */

    function Ring(props) {
      const size = props.size || 62;
      const stroke = props.stroke || 7;
      const pct = clampPct(props.pct);
      const r = (size - stroke) / 2;
      const c = 2 * Math.PI * r;
      const color = props.color || METER_COLOR;
      // fluid (1.1.2): top-row rings scale with the tile body height via CSS (cqh); no inline px size.
      const fluid = !!props.fluid;
      return h('div', { className: 'sysmon-ring-wrap' + (fluid ? ' sysmon-ring-fluid' : ''), style: fluid ? undefined : { width: size + 'px', height: size + 'px' } },
        h('svg', { width: size, height: size, viewBox: '0 0 ' + size + ' ' + size, style: { transform: 'rotate(-90deg)' } },
          h('circle', { cx: size / 2, cy: size / 2, r: r, fill: 'none', stroke: 'var(--dsw-alias-border-l2,rgba(128,128,128,.22))', strokeWidth: stroke }),
          h('circle', {
            cx: size / 2, cy: size / 2, r: r, fill: 'none', stroke: color, strokeWidth: stroke,
            strokeLinecap: 'round', strokeDasharray: c, strokeDashoffset: c * (1 - pct / 100),
            style: { transition: 'stroke-dashoffset .25s ease' },
          })
        ),
        h('span', { className: 'sysmon-ring-num' + (fluid ? ' sysmon-ring-num-fluid' : ''), style: fluid ? undefined : { fontSize: Math.round(size * 0.24) + 'px' } }, props.text !== undefined ? props.text : fmtPct(props.pct))
      );
    }

    function Bar(props) {
      const pct = clampPct(props.pct);
      return h('div', { className: 'sysmon-track' },
        h('div', { className: 'sysmon-fill', style: { width: pct + '%', background: props.color || METER_COLOR } })
      );
    }

    function Stat(props) {
      return h('div', { className: 'sysmon-stat' },
        h('span', { className: 'sysmon-stat-k' }, props.k),
        h('span', { className: 'sysmon-stat-v', style: props.color ? { color: props.color } : undefined }, props.v)
      );
    }

    /* ---------- session tile ---------- */

    function Metric(props) {
      return h('div', { className: 'sysmon-metric', title: props.title || undefined },
        h('span', { className: 'sysmon-metric-k' }, props.k),
        h('span', { className: 'sysmon-metric-v' }, props.v)
      );
    }

    const SessionTile = React.memo(function SessionTile(props) {
      const s = props.s;
      const state = s.running ? 'running' : (s.live ? 'live' : 'idle');
      const label = s.running ? '运行中' : (s.live ? '在线' : '空闲');
      const accent = state === 'running'
        ? 'var(--dsw-alias-state-success-primary,#16a34a)'
        : state === 'live'
          ? 'var(--dsw-alias-brand-primary,#6b5cff)'
          : 'var(--dsw-alias-label-tertiary,#888)';
      const tip = '标题: ' + s.title + '\nID: ' + s.id + (s.cwd ? '\n工作目录: ' + s.cwd : '') + (s.model ? '\n模型: ' + s.model + (s.provider ? ' (' + s.provider + ')' : '') : '') + '\n点击切换到该会话';
      const ctxText = (s.contextTokens !== null && s.contextTokens !== undefined)
        ? fmtTokens(s.contextTokens) + (s.contextWindow ? ' / ' + fmtTokens(s.contextWindow) : '')
        : '—';
      const tot = (s.tokensInput || 0) + (s.tokensOutput || 0);
      const tokenTip = '总计 ' + fmtTokens(s.tokens) + '（输入 ' + fmtTokens(s.tokensInput) + ' · 输出 ' + fmtTokens(s.tokensOutput) + (s.tokens && s.tokens > tot ? ' · 缓存 ' + fmtTokens(s.tokens - tot) : '') + '）';

      const open = () => { if (typeof props.onOpen === 'function') props.onOpen(s.id); };
      return h('div', {
        className: 'sysmon-stile',
        title: tip,
        'data-state': state,
        role: 'button',
        tabIndex: 0,
        onClick: open,
        onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } },
        style: { background: 'radial-gradient(120% 90% at 12% 0%, color-mix(in srgb, ' + accent + ' 13%, transparent), transparent 62%), var(--dsw-alias-bg-layer-1, transparent)' },
      },
        h('div', { className: 'sysmon-stile-top' },
          h('span', { className: 'sysmon-stile-state', style: { color: accent } },
            h('span', { className: 'sysmon-dot', style: { background: accent } }),
            label
          ),
          h('span', { className: 'sysmon-stile-id' }, s.shortId)
        ),
        h('div', { className: 'sysmon-stile-headline' },
          h('span', { className: 'sysmon-stile-title' }, s.title),
          h('span', { className: 'sysmon-stile-ws' }, s.workspace || '—')
        ),
        h('div', { className: 'sysmon-stile-metrics' },
          h(Metric, { k: '上下文', v: ctxText }),
          h(Metric, { k: '模型用时', v: fmtDuration(s.modelMs) }),
          h(Metric, { k: 'Token', v: (s.tokens !== null && s.tokens !== undefined) ? fmtTokens(s.tokens) : '—', title: tokenTip }),
          h(Metric, { k: '费用', v: fmtCost(s.cost, props.rate, props.symbol), title: '会话费用（cost-meter costUsage）' }),
          h(Metric, { k: '模型', v: s.model || '—', title: s.provider ? (s.provider + ' / ' + (s.model || '')) : (s.model || '') })
        ),
        h('div', { className: 'sysmon-stile-foot' },
          h('span', null, s.running ? '刚刚活动' : relTime(s.idleSec)),
          s.live ? h('span', { className: 'sysmon-chip', style: { color: accent } }, 'LIVE') : null
        )
      );
    });

    /* ---------- model summary view (one tile per model) ---------- */

    /** Aggregate every session by its model: context / model time / tokens / cost / TPS. */
    function groupModels(sessions) {
      const map = new Map();
      for (const s of sessions) {
        const key = s.model || '（未指定模型）';
        let g = map.get(key);
        if (!g) { g = { model: key, count: 0, context: 0, modelMs: 0, tokens: 0, cost: 0, decodeTokens: 0, decodeMs: 0, maxTps: 0 }; map.set(key, g); }
        g.count++;
        g.context += s.contextTokens || 0;
        g.modelMs += s.modelMs || 0;
        g.tokens += s.tokens || 0;
        g.cost += s.cost || 0;
        if (s.decodeMs > 0 && s.decodeTokens > 0) {
          g.decodeTokens += s.decodeTokens;
          g.decodeMs += s.decodeMs;
          const tps = s.decodeTokens / s.decodeMs * 1000;
          if (tps > g.maxTps) g.maxTps = tps;
        }
      }
      return Array.from(map.values())
        .filter((g) => g.tokens > 0 || g.context > 0 || g.modelMs > 0 || g.cost > 0)
        .map((g) => Object.assign(g, {
          avgTps: g.decodeMs > 0 ? g.decodeTokens / g.decodeMs * 1000 : null,
          maxTps: g.maxTps > 0 ? g.maxTps : null,
        }))
        .sort((a, b) => (b.cost - a.cost) || (b.tokens - a.tokens));
    }

    const ModelTile = React.memo(function ModelTile(props) {
      const g = props.g;
      const share = props.totalCost > 0 ? Math.round((g.cost / props.totalCost) * 1000) / 10 : 0;
      return h('div', {
        className: 'sysmon-stile sysmon-modeltile',
        title: g.model + ' · ' + g.count + ' 个会话',
        style: { background: 'radial-gradient(120% 90% at 12% 0%, color-mix(in srgb, var(--dsw-alias-brand-primary,#6b5cff) 11%, transparent), transparent 62%), var(--dsw-alias-bg-layer-1, transparent)' },
      },
        h('div', { className: 'sysmon-stile-top' },
          h('span', { className: 'sysmon-stile-state', style: { color: 'var(--dsw-alias-brand-primary,#6b5cff)' } },
            h('span', { className: 'sysmon-dot', style: { background: 'var(--dsw-alias-brand-primary,#6b5cff)' } }),
            '模型'
          ),
          h('span', { className: 'sysmon-stile-meta' }, g.count + ' 个会话 · 占总费用 ' + share + '%')
        ),
        h('div', { className: 'sysmon-stile-title' }, g.model),
        h('div', { className: 'sysmon-stile-metrics' },
          h(Metric, { k: '上下文', v: fmtTokens(g.context) }),
          h(Metric, { k: '模型用时', v: fmtDuration(g.modelMs) }),
          h(Metric, { k: 'Token', v: fmtTokens(g.tokens) }),
          h(Metric, { k: '费用', v: fmtCost(g.cost, props.rate, props.symbol) }),
          h(Metric, { k: '最大 TPS', v: fmtTps(g.maxTps), title: '该模型各会话中最高输出速度（解码 Token / 解码耗时）' }),
          h(Metric, { k: '平均 TPS', v: fmtTps(g.avgTps), title: '按解码 Token 与解码耗时加权的平均输出速度' })
        )
      );
    });

    /* ---------- system tiles (2 x 3, equal size) ---------- */

    const CpuTile = React.memo(function CpuTile(props) {
      const cpu = props.cpu || {};
      const cores = cpu.cores || [];
      let maxCoreLoad = null;
      for (const c of cores) {
        if (c.load !== null && c.load !== undefined && !Number.isNaN(c.load) && (maxCoreLoad === null || c.load > maxCoreLoad)) maxCoreLoad = c.load;
      }
      return h('div', { className: 'sysmon-tile' },
        h('div', { className: 'sysmon-tile-head' },
          h('span', { className: 'sysmon-tile-title' }, 'CPU'),
          h('span', { className: 'sysmon-tile-sub' }, (cores.length ? cores.length + ' 核' : '') + (cpu.max !== null && cpu.max !== undefined ? ' · 最高 ' + fmtTemp(cpu.max) : ''))
        ),
        h('div', { className: 'sysmon-tile-body' },
          h(Ring, { pct: cpu.load, size: 62, stroke: 7, fluid: true }),
          h('div', { className: 'sysmon-stat-col' },
            h(Stat, { k: '温度', v: fmtTemp(cpu.package), color: cpu.package >= 80 ? heatColor(cpu.package) : undefined }),
            h(Stat, { k: '功耗', v: fmtW(cpu.power) })
          )
        ),
        // Bottom strip, same size/position as GPU's VRAM bar: one block per CPU core.
        h('div', { className: 'sysmon-bar-row' },
          h('div', { className: 'sysmon-bar-top' },
            h('span', { className: 'sysmon-stat-k' }, '核心'),
            h('span', { className: 'sysmon-stat-v' }, cores.length ? '最高 ' + fmtPct(maxCoreLoad) : '—')
          ),
          h('div', { className: 'sysmon-corebar' },
            cores.length
              ? cores.map((c, i) => h('span', {
                  key: i,
                  className: 'sysmon-coreblk',
                  title: '核心 ' + c.name + ' · ' + fmtPct(c.load),
                  style: { background: 'color-mix(in srgb, ' + METER_COLOR + ' ' + loadDepth(c.load) + '%, var(--dsw-alias-border-l2, rgba(128,128,128,.22)))' },
                }))
              : h('span', { className: 'sysmon-coreblk' })
          )
        )
      );
    });

    const MemTile = React.memo(function MemTile(props) {
      const ram = props.ram || {};
      const vmem = props.vmem || null;
      const dimms = ram.dimms || [];
      const total = (ram.usedGiB !== null && ram.usedGiB !== undefined && ram.availGiB !== null && ram.availGiB !== undefined) ? round1(ram.usedGiB + ram.availGiB) : null;
      // Bottom strip fallback chain: DIMM temperatures -> virtual memory -> physical usage.
      const vmUsed = vmem && vmem.usedGiB !== null && vmem.usedGiB !== undefined ? vmem.usedGiB : null;
      const vmAvail = vmem && vmem.availGiB !== null && vmem.availGiB !== undefined ? vmem.availGiB : null;
      const vmTotal = vmUsed !== null && vmAvail !== null ? round1(vmUsed + vmAvail) : null;
      const vmPct = vmem && vmem.percent !== null && vmem.percent !== undefined ? vmem.percent : (vmTotal !== null && vmTotal > 0 ? round1(vmUsed / vmTotal * 100) : null);
      const ramPct = ram.percent !== null && ram.percent !== undefined ? ram.percent : (total !== null && total > 0 ? round1(ram.usedGiB / total * 100) : null);
      const useDimms = dimms.length > 0;
      const useVmem = !useDimms && vmTotal !== null;
      const bottomLabel = useDimms ? '内存条温度' : (useVmem ? '虚拟内存' : '内存占用');
      const bottomValue = useDimms
        ? dimms.map((d) => fmtTemp(d.value)).join(' · ')
        : useVmem
          ? (fmtGB(vmUsed) + ' / ' + fmtGB(vmTotal))
          : (total !== null ? (fmtGB(ram.usedGiB) + ' / ' + fmtGB(total)) : '—');
      const bottomPct = useDimms ? null : (useVmem ? vmPct : ramPct);
      const bottomTitle = useDimms
        ? dimms.map((d) => d.name + ' · ' + fmtTemp(d.value)).join('  |  ')
        : useVmem
          ? ('虚拟内存用量 ' + fmtPct(vmPct) + ' · ' + fmtGB(vmUsed) + ' / ' + fmtGB(vmTotal) + '（LHM Virtual Memory；无内存条温度时的替代显示）')
          : ('物理内存占用 ' + fmtPct(ramPct) + ' · ' + fmtGB(ram.usedGiB) + ' / ' + fmtGB(total));
      return h('div', { className: 'sysmon-tile' },
        h('div', { className: 'sysmon-tile-head' },
          h('span', { className: 'sysmon-tile-title' }, '内存'),
          h('span', { className: 'sysmon-tile-sub' }, total === null ? '' : '共 ' + fmtGB(total))
        ),
        h('div', { className: 'sysmon-tile-body' },
          h(Ring, { pct: ram.percent, size: 62, stroke: 7, fluid: true }),
          h('div', { className: 'sysmon-stat-col' },
            h(Stat, { k: '已用', v: fmtGB(ram.usedGiB) }),
            h(Stat, { k: '空闲', v: fmtGB(ram.availGiB) })
          )
        ),
        // Same bottom section/height as before: one thin bar per DIMM, or one fallback bar (virtual memory/physical usage).
        h('div', { className: 'sysmon-bar-row' },
          h('div', { className: 'sysmon-bar-top' },
            h('span', { className: 'sysmon-stat-k' }, bottomLabel),
            h('span', {
              className: 'sysmon-stat-v',
              style: { overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 },
              title: bottomTitle,
            }, bottomValue)
          ),
          h('div', { className: 'sysmon-dimmbar' },
            useDimms
              ? dimms.map((d, i) => h('div', {
                  key: i,
                  className: 'sysmon-dimm-track',
                  title: d.name + ' · ' + fmtTemp(d.value),
                }, h('div', { className: 'sysmon-dimm-fill', style: { width: clampPct(d.value) + '%', background: METER_COLOR } })))
              : h('div', { className: 'sysmon-dimm-track', title: bottomTitle },
                  bottomPct !== null && bottomPct !== undefined
                    ? h('div', { className: 'sysmon-dimm-fill', style: { width: clampPct(bottomPct) + '%', background: METER_COLOR } })
                    : null)
          )
        )
      );
    });

    const GpuTile = React.memo(function GpuTile(props) {
      const gpu = props.gpu || {};
      const ram = props.ram || {};
      const used = gpu.memUsedMB, total = gpu.memTotalMB;
      const dedOk = used !== null && used !== undefined && total !== null && total !== undefined && total > 0;
      const sharedUsed = gpu.sharedUsedMB, sharedTotal = gpu.sharedTotalMB;
      const sharedOk = sharedUsed !== null && sharedUsed !== undefined && sharedTotal !== null && sharedTotal !== undefined && sharedTotal > 0;
      const memPct = dedOk ? round1(used / total * 100) : null;
      const sharedPct = sharedOk ? round1(sharedUsed / sharedTotal * 100) : null;
      const gb = (mb) => (mb === null || mb === undefined || Number.isNaN(mb)) ? '—' : String(round1(mb / 1024));
      const pair = (u, t) => (u === null || u === undefined || t === null || t === undefined || Number.isNaN(u) || Number.isNaN(t)) ? '—' : gb(u) + '/' + gb(t) + ' GB';

      // Keep two bar slots. Normal dGPU: dedicated + shared. Intel/AMD iGPU (no dedicated VRAM):
      // the free slot becomes system-RAM usage, because shared GPU memory is taken from system RAM.
      const bars = [];
      if (dedOk) bars.push({ key: 'ded', label: '专用显存', value: pair(used, total), pct: memPct, title: '专用显存用量 ' + fmtPct(memPct) + ' · ' + fmtMB(used) + ' / ' + fmtMB(total) });
      if (sharedOk) bars.push({ key: 'shared', label: '共享显存', value: pair(sharedUsed, sharedTotal), pct: sharedPct, title: '共享显存用量 ' + fmtPct(sharedPct) + ' · ' + fmtMB(sharedUsed) + ' / ' + fmtMB(sharedTotal) + '（上限为系统内存的一半）' });
      const ramUsed = ram.usedGiB, ramAvail = ram.availGiB;
      const ramOk = ramUsed !== null && ramUsed !== undefined && ramAvail !== null && ramAvail !== undefined;
      const ramTotal = ramOk ? round1(ramUsed + ramAvail) : null;
      const ramPct = ramOk ? (ram.percent !== null && ram.percent !== undefined ? ram.percent : round1(ramUsed / (ramUsed + ramAvail) * 100)) : null;
      if (bars.length < 2 && ramOk) bars.push({ key: 'ram', label: '系统内存', value: String(round1(ramUsed)) + '/' + String(ramTotal) + ' GB', pct: ramPct, title: '系统内存用量 ' + fmtPct(ramPct) + ' · ' + fmtGB(ramUsed) + ' / ' + fmtGB(ramTotal) });

      // Top-right stats: temperature/power when available; otherwise fill the same two rows with
      // clock / memory-load / load. Intel iGPUs often have no GPU temperature, but do have clocks.
      const stats = [];
      if (gpu.core !== null && gpu.core !== undefined) stats.push(h(Stat, { key: 'temp', k: '温度', v: fmtTemp(gpu.core), color: gpu.core >= 80 ? heatColor(gpu.core) : undefined }));
      if (gpu.power !== null && gpu.power !== undefined) stats.push(h(Stat, { key: 'power', k: '功耗', v: fmtW(gpu.power) }));
      if (stats.length < 2 && gpu.clock !== null && gpu.clock !== undefined) stats.push(h(Stat, { key: 'clock', k: '频率', v: fmtMHz(gpu.clock) }));
      if (stats.length < 2 && gpu.memLoad !== null && gpu.memLoad !== undefined) stats.push(h(Stat, { key: 'memload', k: '显存负载', v: fmtPct(gpu.memLoad) }));
      if (stats.length < 2 && gpu.load !== null && gpu.load !== undefined) stats.push(h(Stat, { key: 'load', k: 'GPU 负载', v: fmtPct(gpu.load) }));
      if (stats.length === 0) stats.push(h(Stat, { key: 'na', k: '状态', v: '无传感器数据' }));
      const shownStats = stats.slice(0, 2);

      return h('div', { className: 'sysmon-tile' },
        h('div', { className: 'sysmon-tile-head' },
          h('span', { className: 'sysmon-tile-title' }, 'GPU'),
          h('span', { className: 'sysmon-tile-sub', title: gpu.name || '' }, gpu.name || '')
        ),
        h('div', { className: 'sysmon-tile-body' },
          h(Ring, { pct: gpu.load, size: 62, stroke: 7, fluid: true }),
          h('div', { className: 'sysmon-stat-col' }, shownStats)
        ),
        bars.length
          ? h('div', { className: 'sysmon-gpu-bars' },
              bars.map((b) => h('div', { key: b.key, className: 'sysmon-gpubar', title: b.title },
                h('div', { className: 'sysmon-bar-top' },
                  h('span', { className: 'sysmon-stat-k' }, b.label),
                  h('span', { className: 'sysmon-stat-v' }, b.value)
                ),
                h(Bar, { pct: b.pct })
              ))
            )
          : h('div', { className: 'sysmon-muted' }, '未检测到显存数据')
      );
    });

    /* 1.1.4: LHM 的 super-I/O 风扇没有 CPU/系统标签（只有 Fan #1..#7）。
       排序：CPU 风扇 → GPU 风扇 → 其他系统风扇。
       CPU 风扇：名字带 CPU 的优先；否则取转速最高的非 GPU 风扇（本机 = Fan #1，2360 rpm，控速 80%）。 */
    function orderFans(fans, gpuFan) {
      const gpu = [];
      const sys = [];
      for (const f of fans || []) {
        if (!f || !(f.rpm > 0)) continue;
        (/gpu/i.test(String(f.name || '')) ? gpu : sys).push(f);
      }
      if (gpuFan !== null && gpuFan !== undefined && gpuFan > 0 && !gpu.some((f) => f.rpm === gpuFan)) {
        gpu.push({ name: 'GPU Fan', rpm: gpuFan });
      }
      let cpu = null;
      for (const f of sys) if (/cpu/i.test(String(f.name || ''))) cpu = f;
      if (!cpu) for (const f of sys) if (!cpu || f.rpm > cpu.rpm) cpu = f;
      const rest = sys.filter((f) => f !== cpu).sort((a, b) => String(a.name).localeCompare(String(b.name), 'zh-CN', { numeric: true }));
      const out = [];
      if (cpu) out.push(Object.assign({}, cpu, { kind: 'cpu' }));
      for (const g of gpu) out.push(Object.assign({}, g, { kind: 'gpu' }));
      for (const f of rest) out.push(Object.assign({}, f, { kind: 'sys' }));
      return out;
    }

    function batteryStateText(s) {
      if (s === 'charging') return '充电中';
      if (s === 'discharging') return '放电中';
      if (s === 'full') return '已充满';
      return '';
    }

    /** When no fan sensor exists, reuse the fan rows for battery and CPU/GPU power information. */
    function buildPowerRows(cpu, gpu, battery) {
      const rows = [];
      const add = (k, v, title) => {
        if (v === null || v === undefined || v === '—') return;
        rows.push({ key: k, k: k, v: v, title: title });
      };
      const b = battery || {};
      const bState = batteryStateText(b.state);
      if (b.level !== null && b.level !== undefined) add('电池电量', fmtPct(b.level), b.name ? ('电池：' + b.name) : undefined);
      if (b.powerW !== null && b.powerW !== undefined) {
        const k = b.state === 'charging' ? '充电功率' : b.state === 'discharging' ? '放电功率' : '电池功率';
        add(k, fmtW(b.powerW));
      } else if (bState) {
        add('电池状态', bState);
      }
      const cpuW = cpu && typeof cpu.power === 'number' && Number.isFinite(cpu.power) ? cpu.power : null;
      const gpuW = gpu && typeof gpu.power === 'number' && Number.isFinite(gpu.power) ? gpu.power : null;
      add('CPU 功耗', fmtW(cpuW));
      add('GPU 功耗', fmtW(gpuW));
      if (cpuW !== null || gpuW !== null) add('合计功耗', fmtW((cpuW || 0) + (gpuW || 0)), 'CPU 功耗 + GPU 功耗（仅供参考，并非整机功耗）');
      if (b.voltage !== null && b.voltage !== undefined) add('电池电压', fmtVolt(b.voltage));
      if (b.temp !== null && b.temp !== undefined) add('电池温度', fmtTemp(b.temp));
      if (b.remainingSec !== null && b.remainingSec !== undefined) add('预计续航', fmtDuration(b.remainingSec * 1000));
      if (cpu && cpu.package !== null && cpu.package !== undefined) add('CPU 温度', fmtTemp(cpu.package));
      if (gpu && gpu.core !== null && gpu.core !== undefined) add('GPU 温度', fmtTemp(gpu.core));
      if (!rows.length) {
        add('CPU 负载', fmtPct(cpu && cpu.load));
        add('GPU 负载', fmtPct(gpu && gpu.load));
      }
      return rows;
    }

    const FanTile = React.memo(function FanTile(props) {
      const ordered = orderFans(props.fans || [], props.gpuFan);
      const hasFans = ordered.length > 0;
      const fanRows = ordered.map((f, i) => ({
        key: 'fan-' + f.kind + '-' + (f.name || i),
        k: f.kind === 'cpu' ? 'CPU 风扇' : f.name,
        v: Math.round(f.rpm) + ' rpm',
        kTitle: f.kind === 'cpu' ? '推断为 CPU 风扇（LHM: ' + f.name + '）' : undefined,
      }));
      const rows = hasFans ? fanRows : buildPowerRows(props.cpu, props.gpu, props.battery);
      const hasRows = rows.length > 0;
      const fitRef = React.useRef(null);
      const [cap, setCap] = React.useState(4); // slots; 2 columns x rows that fit
      React.useEffect(() => {
        const el = fitRef.current;
        if (!el) return undefined;
        function measure() {
          // grid is absolutely positioned inside .sysmon-fan-fit at top:14.7px; rows are 26.4px + 4px gap.
          // +1.5px tolerance: clientHeight is an integer while the real fit can be fractional (71 → 2 rows).
          const rowsFit = Math.max(0, Math.floor((el.clientHeight - 14.7 + 4 + 1.5) / 30.4));
          const next = rowsFit * 2;
          setCap((prev) => (prev === next ? prev : next));
        }
        measure();
        if (typeof ResizeObserver !== 'undefined') {
          const ro = new ResizeObserver(measure);
          ro.observe(el);
          return () => ro.disconnect();
        }
        window.addEventListener('resize', measure);
        return () => window.removeEventListener('resize', measure);
      }, [hasRows, hasFans]);
      const shown = rows.slice(0, Math.max(0, cap));
      const battery = props.battery || null;
      const bState = battery ? batteryStateText(battery.state) : '';
      let sub;
      if (hasFans) sub = ordered.length + ' 个在转';
      else if (battery && battery.level !== null && battery.level !== undefined) sub = '电池 ' + fmtPct(battery.level) + (bState ? ' · ' + bState : '');
      else if (bState) sub = bState;
      else sub = '无风扇 · 用电信息';
      return h('div', { className: 'sysmon-tile' },
        h('div', { className: 'sysmon-tile-head' },
          h('span', { className: 'sysmon-tile-title' }, hasFans ? '风扇' : '电源'),
          h('span', { className: 'sysmon-tile-sub', title: rows.length > shown.length ? ('共 ' + rows.length + ' 项，按磁贴高度显示前 ' + shown.length + ' 项') : undefined }, sub)
        ),
        hasRows
          ? h('div', { className: 'sysmon-fan-fit', ref: fitRef },
              h('div', { className: 'sysmon-fan-grid' },
                shown.map((r, i) => h('div', { key: r.key || i, className: 'sysmon-fan', title: r.title || undefined },
                  h('span', { className: 'sysmon-fan-k', title: r.kTitle || undefined }, r.k),
                  h('span', { className: 'sysmon-fan-v' }, r.v)
                ))
              )
            )
          : h('div', { className: 'sysmon-muted' }, '没有风扇，也没有可用的电池/功耗数据')
      );
    });

    const DiskTile = React.memo(function DiskTile(props) {
      const disks = props.disks || [];
      return h('div', { className: 'sysmon-tile' },
        h('div', { className: 'sysmon-tile-head' },
          h('span', { className: 'sysmon-tile-title' }, '硬盘'),
          h('span', { className: 'sysmon-tile-sub' }, disks.length + ' 块')
        ),
        disks.length === 0
          ? h('div', { className: 'sysmon-muted' }, '没有读取到磁盘传感器')
          : h('div', { className: 'sysmon-mini-list' },
              disks.map((d) => h('div', { key: d.name, className: 'sysmon-disk-row' },
                h('div', { className: 'sysmon-disk-top' },
                  h('span', { className: 'sysmon-disk-name', title: d.name }, d.name),
                  h('span', { className: 'sysmon-disk-meta' }, fmtTemp(d.temp) + ' · ' + fmtPct(d.usedPct))
                ),
                h(Bar, { pct: d.usedPct })
              ))
            )
      );
    });

    const NetTile = React.memo(function NetTile(props) {
      const n = props.network || (props.nics && props.nics[0]) || null;
      if (!n) {
        return h('div', { className: 'sysmon-tile' },
          h('div', { className: 'sysmon-tile-head' }, h('span', { className: 'sysmon-tile-title' }, '网络')),
          h('div', { className: 'sysmon-muted' }, '没有网卡数据')
        );
      }
      return h('div', { className: 'sysmon-tile' },
        h('div', { className: 'sysmon-tile-head' },
          h('span', { className: 'sysmon-tile-title' }, '网络'),
          h('span', { className: 'sysmon-tile-sub' }, n.name)
        ),
        h('div', { className: 'sysmon-net-grid' },
          h('div', { className: 'sysmon-net-cell' },
            h('span', { className: 'sysmon-net-label' },
              h('span', { className: 'sysmon-net-arrow', style: { color: 'var(--dsw-alias-state-success-primary,#16a34a)' } }, '↓'),
              '下载'
            ),
            h('span', { className: 'sysmon-net-val' }, fmtKBps(n.downKBps))
          ),
          h('div', { className: 'sysmon-net-cell' },
            h('span', { className: 'sysmon-net-label' },
              h('span', { className: 'sysmon-net-arrow', style: { color: 'var(--dsw-alias-brand-primary,#6b5cff)' } }, '↑'),
              '上传'
            ),
            h('span', { className: 'sysmon-net-val' }, fmtKBps(n.upKBps))
          ),
          h('div', { className: 'sysmon-net-cell' },
            h('span', { className: 'sysmon-net-label' }, h('span', { className: 'sysmon-net-arrow' }, ''), '利用率'),
            h('span', { className: 'sysmon-net-val' }, fmtPct(n.util))
          ),
          h('div', { className: 'sysmon-net-cell', title: '累计 ↓ ' + fmtGB(n.downloadedGB) + ' · ↑ ' + fmtGB(n.uploadedGB) },
            h('span', { className: 'sysmon-net-label' }, h('span', { className: 'sysmon-net-arrow' }, ''), '累计'),
            h('span', { className: 'sysmon-net-val' }, fmtGB((n.downloadedGB === null || n.downloadedGB === undefined) && (n.uploadedGB === null || n.uploadedGB === undefined) ? null : round1((n.downloadedGB || 0) + (n.uploadedGB || 0))))
          )
        )
      );
    });

    /* ---------- header temperature chip (merged from dsh-temp-monitor) ---------- */

    const TEMPS_API = '/api/dsh-sysmon-plus/temps';
    const TEMP_POLL_MS = 3000;

    /**
     * Compact chip in the session header: "🌡 31°C 0.6% · GPU 52°C 0.7%" plus a
     * hover breakdown (CPU max/avg/power, GPU VRAM/power, RAM, disk, fans).
     * This is the old dsh-temp-monitor's UI, now served by dsh-sysmon-plus's own
     * /api/dsh-sysmon-plus/temps route so only one plugin is needed.
     */
    function TempChip() {
      const [data, setData] = React.useState(null);

      React.useEffect(() => {
        let alive = true;
        function load() {
          fetch(TEMPS_API, { cache: 'no-store' })
            .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
            .then((j) => { if (alive) setData(j); })
            .catch((e) => { if (alive) setData({ ok: false, error: String(e && e.message || e) }); });
        }
        load();
        const t = setInterval(load, TEMP_POLL_MS);
        return () => { alive = false; clearInterval(t); };
      }, []);

      let title;
      let text;
      let color = 'inherit';

      if (!data) {
        title = '温度监控：读取中…';
        text = '🌡 …';
      } else if (data.ok === false) {
        title = '温度监控：' + (data.error || '不可用') + '\n（需要 LibreHardwareMonitor 在 127.0.0.1:8085 运行）';
        text = '🌡 —';
      } else {
        const cpu = data.cpu || {};
        const gpu = data.gpu || {};
        const ram = data.ram || {};
        const nvme = data.nvme || {};
        const cpuTemp = cpu.package !== null && cpu.package !== undefined ? cpu.package : cpu.max;
        const gpuTemp = gpu.core;
        const hot = Math.max(cpuTemp === null || cpuTemp === undefined ? -1 : cpuTemp, gpuTemp === null || gpuTemp === undefined ? -1 : gpuTemp);
        if (hot >= 95) color = '#dc2626';
        else if (hot >= 80) color = '#d97706';

        const lines = [];
        lines.push(
          'CPU  ' + fmtTemp(cpuTemp) +
          '  (最高 ' + fmtTemp(cpu.max) + ' / 平均 ' + fmtTemp(cpu.avg) + ')' +
          ' · 负载 ' + fmtPct(cpu.load) +
          ' · 功耗 ' + fmtW(cpu.power)
        );
        lines.push(
          'GPU  ' + fmtTemp(gpuTemp) +
          (gpu.name ? '  (' + gpu.name + ')' : '') +
          ' · 负载 ' + fmtPct(gpu.load) +
          ' · 显存 ' + fmtPct(gpu.memLoad) +
          ' · 功耗 ' + fmtW(gpu.power)
        );
        let ramLine = '内存 ' + fmtPct(ram.percent);
        if (ram.usedGiB !== null && ram.usedGiB !== undefined) {
          ramLine += '  (' + round1(ram.usedGiB) + ' GB 已用';
          if (ram.availGiB !== null && ram.availGiB !== undefined) ramLine += ' / ' + round1(ram.usedGiB + ram.availGiB) + ' GB';
          ramLine += ')';
        }
        if (ram.max !== null && ram.max !== undefined) ramLine += ' · DIMM 最高 ' + fmtTemp(ram.max);
        lines.push(ramLine);
        lines.push('NVMe ' + fmtTemp(nvme.max));
        if (data.fans && data.fans.length) {
          lines.push('风扇 ' + data.fans.map((f) => f.name + ' ' + f.rpm + ' rpm').join('  '));
        }
        title = lines.join('\n');

        text = '🌡 ' + fmtTemp(cpuTemp);
        if (cpu.load !== null && cpu.load !== undefined) text += ' ' + fmtPct(cpu.load);
        text += ' · GPU ' + fmtTemp(gpuTemp);
        if (gpu.load !== null && gpu.load !== undefined) text += ' ' + fmtPct(gpu.load);
      }

      return h('span', {
        title: title,
        style: {
          display: 'inline-flex',
          alignItems: 'center',
          gap: '4px',
          padding: '0 6px',
          fontSize: '12px',
          lineHeight: '20px',
          whiteSpace: 'nowrap',
          borderRadius: '6px',
          color: color,
          opacity: 0.92,
          cursor: 'default',
          userSelect: 'none',
        },
      }, text);
    }

    /* ---------- page ---------- */

    const Panel = React.memo(function Panel(props) {
      const [intervalMs, setIntervalMs] = React.useState(DEFAULT_INTERVAL);
      const [sortKey, setSortKey] = React.useState('activity');
      const [view, setView] = React.useState('sessions');
      const [snap, setSnap] = React.useState(() => (panelCache ? panelCache.snap : null));
      const [err, setErr] = React.useState(null);
      const [updatedAt, setUpdatedAt] = React.useState(() => (panelCache ? panelCache.updatedAt : 0));
      const [reloadTick, setReloadTick] = React.useState(0);

      // DSH's authoritative per-Session running state (the same table the workspace session list uses).
      // It comes from Host Session list baselines + `api-session/status` events, so a background task that
      // keeps the Agent running without touching session files is still shown as 运行中 here.
      const liveStatuses = typeof props.useSessionStatus === 'function' ? props.useSessionStatus((s) => s) : null;
      const liveSessionList = typeof props.useSessions === 'function' ? props.useSessions((s) => s) : null;

      React.useEffect(() => {
        let alive = true;
        let inflight = null;
        function load() {
          // DSH may keep/hide the panel; skip polling while the window is hidden.
          if (document.visibilityState === 'hidden') return;
          if (inflight) return; // no overlap: a slow request must not be aborted by the next tick
          const ctrl = new AbortController();
          inflight = ctrl;
          let timer = setTimeout(() => { try { ctrl.abort(); } catch {} }, 12000);
          fetch(API, { cache: 'no-store', signal: ctrl.signal })
            .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
            .then((j) => {
              if (!alive || inflight !== ctrl) return;
              const now = Date.now();
              panelCache = { snap: j, updatedAt: now };
              setSnap(j);
              setErr(null);
              setUpdatedAt(now);
            })
            .catch((e) => {
              if (!alive || inflight !== ctrl) return;
              setErr(e && e.name === 'AbortError' ? '请求超时（12 秒），正在重试' : String(e && e.message || e));
            })
            .finally(() => {
              clearTimeout(timer);
              if (inflight === ctrl) inflight = null;
            });
        }
        function onVisible() { if (document.visibilityState === 'visible') load(); }
        load();
        const t = setInterval(load, intervalMs);
        document.addEventListener('visibilitychange', onVisible);
        window.addEventListener('focus', onVisible);
        return () => {
          alive = false;
          clearInterval(t);
          document.removeEventListener('visibilitychange', onVisible);
          window.removeEventListener('focus', onVisible);
          try { if (inflight) inflight.abort(); } catch {}
        };
      }, [intervalMs, reloadTick]);

      const sys = snap && snap.system ? snap.system : null;
      const sessions = snap && snap.sessions ? snap.sessions : null;
      const loading = snap === null;
      const sessionsLoading = !sessions;
      const sessionFailed = !!(sessions && sessions.ok === false);
      const all = sessions && sessions.list ? sessions.list : [];
      const sorted = all.slice().sort((a, b) => sortValue(b, sortKey) - sortValue(a, sortKey));
      // Override the host's mtime-based guess with DSH's real running state when available.
      // Same inputs as the workspace session rows: sessionStatus.running, sessions list summary.running,
      // and running subagents (runningSubagentCount > 0 makes the row show its ongoing indicator too).
      const tiles = sorted.slice(0, TILE_LIMIT).map((s) => {
        const st = liveStatuses && typeof liveStatuses.get === 'function' ? liveStatuses.get(s.id) : null;
        const summary = liveSessionList && liveSessionList.byId ? liveSessionList.byId[s.id] : null;
        const fromDsh = st && st.running !== undefined ? st.running : (summary && summary.running !== undefined ? summary.running : undefined);
        let running = fromDsh === undefined ? s.running === true : fromDsh === true;
        if (!running && liveStatuses && liveSessionList && liveSessionList.projectionsBySession) {
          const pj = liveSessionList.projectionsBySession[s.id];
          const children = pj && pj.values ? pj.values.subagentCatalog : null;
          if (Array.isArray(children)) {
            for (const child of children) {
              const cst = liveStatuses.get(child.id);
              const crow = liveSessionList.byId ? liveSessionList.byId[child.id] : null;
              const cr = cst && cst.running !== undefined ? cst.running : (crow ? crow.running : undefined);
              if (cr === true) { running = true; break; }
            }
          }
        }
        return running === s.running ? s : Object.assign({}, s, { running: running, live: s.live || running });
      });
      const costRate = (sessions && sessions.costRate) || 7.2;
      const costSymbol = (sessions && sessions.costSymbol) || '¥';
      // useMemo: keep group objects referentially stable so React.memo(ModelTile) can skip
      // re-renders when DSH re-renders the main slot (e.g. while resizing the window).
      const modelGroups = React.useMemo(() => groupModels(all), [all]);
      const totalCost = React.useMemo(() => modelGroups.reduce((sum, g) => sum + g.cost, 0), [modelGroups]);

      return h('div', { className: 'sysmon-page' },
        h('style', { dangerouslySetInnerHTML: { __html: CSS } }),
        h('div', { className: 'sysmon-head' },
          h('span', { className: 'sysmon-title' }, h('span', { className: 'sysmon-title-dot' }), '系统与项目监测'),
          h('div', { className: 'sysmon-tools' },
            h('span', { className: 'sysmon-muted' }, '刷新间隔'),
            h('select', {
              className: 'sysmon-select',
              value: intervalMs,
              onChange: (e) => setIntervalMs(Number(e.target.value)),
              title: '最低 1 秒',
            }, INTERVALS.map((ms) => h('option', { key: ms, value: ms }, (ms / 1000) + ' 秒'))),
            h('button', { className: 'sysmon-btn', onClick: () => setReloadTick((n) => n + 1) }, '立即刷新'),
            h('span', { className: 'sysmon-muted' }, loading ? (err ? '加载失败，重试中…' : '正在读取…') : ('更新于 ' + new Date(updatedAt || snap.at || Date.now()).toLocaleTimeString('zh-CN', { hour12: false })))
          )
        ),
        err ? h('div', { className: 'sysmon-notice' }, '请求失败：' + err + (snap ? '（显示的是上次数据，正在自动重试）' : '（正在自动重试…）')) : null,

        h('div', { className: 'sysmon-section sysmon-sessions-sec' },
          h('div', { className: 'sysmon-sec-head' },
            h('h3', {
              className: 'sysmon-tab' + (view === 'sessions' ? ' is-active' : ''),
              role: 'button',
              tabIndex: 0,
              title: '点击显示会话磁贴',
              onClick: () => setView('sessions'),
              onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setView('sessions'); } },
            }, '会话活动'),
            h('select', {
              className: 'sysmon-select sysmon-sort',
              value: sortKey,
              onChange: (e) => setSortKey(e.target.value),
              title: '排序方式（降序）',
            }, SORT_OPTIONS.map((o) => h('option', { key: o.key, value: o.key }, o.label))),
            h('button', {
              className: 'sysmon-btn sysmon-view-btn' + (view === 'models' ? ' is-active' : ''),
              onClick: () => setView('models'),
              title: '按模型汇总所有会话',
            }, '模型汇总')
          ),
          sessions && sessions.notice ? h('div', { className: 'sysmon-notice' }, sessions.notice) : null,
          h('div', { className: 'sysmon-stiles-wrap' },
            view === 'models'
              ? (sessionsLoading
                  ? h('div', { className: 'sysmon-empty' }, '正在读取模型统计…')
                  : sessionFailed && modelGroups.length === 0
                    ? h('div', { className: 'sysmon-empty' }, '会话数据暂不可用')
                    : modelGroups.length === 0
                      ? h('div', { className: 'sysmon-empty' }, '暂无模型统计数据')
                      : h('div', { className: 'sysmon-stiles' },
                          modelGroups.slice(0, TILE_LIMIT).map((g) => h(ModelTile, { key: g.model, g: g, rate: costRate, symbol: costSymbol, totalCost: totalCost }))
                        ))
              : (sessionsLoading
                  ? h('div', { className: 'sysmon-empty' }, '正在读取会话…')
                  : sessionFailed && all.length === 0
                    ? h('div', { className: 'sysmon-empty' }, '会话数据暂不可用，请查看上方提示')
                    : all.length === 0
                      ? h('div', { className: 'sysmon-empty' }, '没有会话')
                      : h('div', { className: 'sysmon-stiles' },
                          tiles.map((s) => h(SessionTile, { key: s.id, s: s, rate: costRate, symbol: costSymbol, onOpen: props.openSession }))
                        ))
          )
        ),

        h('div', { className: 'sysmon-section sysmon-system-sec' },
          h('div', { className: 'sysmon-sec-head' },
            h('h3', null, '系统资源')
          ),
          sys && sys.ok === false ? h('div', { className: 'sysmon-notice' }, sys.error || 'LibreHardwareMonitor 不可用') : null,
          sys && sys.ok ? h('div', { className: 'sysmon-sgrid' },
            h(CpuTile, { cpu: sys.cpu }),
            h(MemTile, { ram: sys.ram, vmem: sys.vmem || null }),
            h(GpuTile, { gpu: sys.gpu, ram: sys.ram || null }),
            h(FanTile, { fans: sys.fans, gpuFan: sys.gpu ? sys.gpu.fan : null, battery: sys.battery || null, cpu: sys.cpu || null, gpu: sys.gpu || null }),
            h(DiskTile, { disks: sys.disks }),
            h(NetTile, { network: sys.network || null, nics: sys.nics })
          ) : (sys ? null : h('div', { className: 'sysmon-empty' }, loading ? '正在读取…' : '系统数据暂不可用'))
        )
      );
    });

    /* ---------- sidebar icon ---------- */

    function PanelIcon(props) {
      const size = Number.isFinite(props && props.size) && props.size > 0 ? props.size : 16;
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': 'true', focusable: 'false', style: { display: 'block' },
      },
        h('path', { d: 'M3.6 18.4a8.4 8.4 0 1 1 16.8 0' }),
        h('path', { d: 'M12 18.4l4.6-5.6' }),
        h('circle', { cx: 12, cy: 18.4, r: 1.5, fill: 'currentColor', stroke: 'none' }),
        h('path', { d: 'M5 21h14' })
      );
    }

    return {
      inject: ['slots', 'sessions', 'uiSession', 'uiSession.sessionStatus'],
      apply(ctx) {
        // Jump to a session: uiWorkspace.openSession(sessionId) is the client
        // navigation entry (same call the sidebar / multi-tenant plugin use).
        const openSession = (sessionId) => {
          try {
            const nav = (typeof ctx.get === 'function' ? ctx.get('uiWorkspace') : undefined) || ctx.uiWorkspace;
            if (nav && typeof nav.openSession === 'function') {
              nav.openSession(sessionId);
              return;
            }
          } catch {}
          try {
            const sessions = (typeof ctx.get === 'function' ? ctx.get('sessions') : undefined) || ctx.sessions;
            if (sessions && typeof sessions.open === 'function') sessions.open(sessionId);
          } catch {}
        };
        const MainPanel = (props) => h(Panel, Object.assign({}, props, { openSession }));

        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
        }, MainPanel));

        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 41,
          label: () => '系统监测',
        }, PanelIcon));

        // Header temperature chip (merged from dsh-temp-monitor, 1.1.0). id kept
        // distinct from the old plugin's "dsh-temp-monitor" so an uninstall of the
        // old plugin leaves no duplicate chip.
        ctx.slots.inject('conversation.session.header.actions', () => ctx.slots.register({
          name: 'conversation.session.header.actions',
          id: 'dsh-sysmon-plus-temp',
          order: 3,
        }, TempChip));
      },
    };
  },
});
