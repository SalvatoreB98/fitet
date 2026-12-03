/**
 * Restituisce l'HTML completo della dashboard /admin/analytics
 * con stile minimale ispirato a Vercel Web Analytics.
 */
export function renderAnalyticsAdminHtml(): string {
  return `<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="robots" content="noindex, nofollow" />
  <title>Analytics | Portale Risultati FITeT</title>
  <script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.7/dist/chart.umd.min.js"></script>
  <style>
    :root {
      --bg: #000000;
      --surface: #0a0a0a;
      --surface-hover: #141414;
      --border: #242424;
      --border-strong: #333333;
      --text: #ededed;
      --muted: #888888;
      --blue: #0070f3;
      --blue-soft: rgba(0, 112, 243, 0.18);
      --green-bg: rgba(16, 185, 129, 0.15);
      --green-text: #34d399;
      --bar-fill: rgba(255, 255, 255, 0.065);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, 'Inter', 'Segoe UI', Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      min-height: 100vh;
      padding: 24px 16px 48px;
      -webkit-font-smoothing: antialiased;
    }
    .container {
      max-width: 1180px;
      margin: 0 auto;
    }
    .topbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
      margin-bottom: 18px;
    }
    .title-wrap {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .title-row {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }
    .title-row h1 {
      margin: 0;
      font-size: 1.25rem;
      font-weight: 600;
      letter-spacing: -0.02em;
    }
    .gdpr-badge {
      display: inline-flex;
      align-items: center;
      font-size: 0.72rem;
      font-weight: 500;
      padding: 3px 9px;
      border-radius: 999px;
      background: var(--green-bg);
      color: var(--green-text);
      border: 1px solid rgba(52, 211, 153, 0.25);
    }
    .subtitle {
      margin: 0;
      color: var(--muted);
      font-size: 0.8rem;
    }
    .controls {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
    .range-btn {
      background: var(--surface);
      color: var(--muted);
      border: 1px solid var(--border);
      padding: 7px 12px;
      border-radius: 8px;
      font-weight: 500;
      font-size: 0.8rem;
      cursor: pointer;
      transition: border-color 0.15s ease, color 0.15s ease, background 0.15s ease;
    }
    .range-btn:hover {
      border-color: var(--border-strong);
      color: var(--text);
      background: var(--surface-hover);
    }
    .range-btn.active {
      background: #171717;
      border-color: #444444;
      color: #ffffff;
    }
    .warn-banner {
      background: rgba(245, 158, 11, 0.1);
      border: 1px solid rgba(245, 158, 11, 0.35);
      color: #fcd34d;
      padding: 10px 14px;
      border-radius: 8px;
      margin-bottom: 16px;
      font-size: 0.82rem;
      display: none;
    }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 10px;
      overflow: hidden;
    }
    .main-card {
      margin-bottom: 16px;
    }
    .metric-tabs {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      border-bottom: 1px solid var(--border);
    }
    @media (max-width: 640px) {
      .metric-tabs {
        grid-template-columns: 1fr;
      }
    }
    .metric-tab {
      appearance: none;
      background: transparent;
      border: 0;
      border-right: 1px solid var(--border);
      padding: 16px 20px;
      text-align: left;
      cursor: pointer;
      color: var(--text);
      position: relative;
      transition: background 0.15s ease;
    }
    .metric-tab:last-child {
      border-right: 0;
    }
    @media (max-width: 640px) {
      .metric-tab {
        border-right: 0;
        border-bottom: 1px solid var(--border);
      }
      .metric-tab:last-child {
        border-bottom: 0;
      }
    }
    .metric-tab:hover {
      background: rgba(255, 255, 255, 0.025);
    }
    .metric-tab.active {
      background: rgba(255, 255, 255, 0.03);
    }
    .metric-tab.active::after {
      content: '';
      position: absolute;
      left: 0;
      right: 0;
      bottom: -1px;
      height: 2px;
      background: var(--metric-color, #ededed);
    }
    .metric-label-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 8px;
    }
    .metric-label {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      font-size: 0.8rem;
      color: var(--muted);
      font-weight: 500;
    }
    .metric-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--metric-color, #ededed);
      opacity: 0.35;
      transition: opacity 0.15s ease, transform 0.15s ease;
    }
    .metric-tab.active .metric-dot {
      opacity: 1;
      transform: scale(1.1);
    }
    .metric-tab.active .metric-label {
      color: var(--text);
    }
    .metric-toggle-chip {
      font-size: 0.68rem;
      font-weight: 600;
      padding: 2px 7px;
      border-radius: 999px;
      border: 1px solid var(--border);
      color: var(--muted);
      background: rgba(255, 255, 255, 0.02);
      transition: all 0.15s ease;
    }
    .metric-tab.active .metric-toggle-chip {
      border-color: var(--metric-color, #ededed);
      color: var(--text);
      background: rgba(255, 255, 255, 0.06);
    }
    .chart-toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
      padding: 10px 18px 0;
    }
    .chart-toolbar-hint {
      font-size: 0.74rem;
      color: var(--muted);
    }
    .chart-toolbar-actions {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
    .chart-tool-btn {
      appearance: none;
      background: rgba(255, 255, 255, 0.02);
      color: var(--muted);
      border: 1px solid var(--border);
      padding: 4px 10px;
      border-radius: 6px;
      font-size: 0.74rem;
      font-weight: 500;
      cursor: pointer;
      transition: all 0.15s ease;
    }
    .chart-tool-btn:hover {
      border-color: var(--border-strong);
      color: var(--text);
      background: var(--surface-hover);
    }
    .chart-tool-btn.active {
      background: #171717;
      border-color: #444444;
      color: #ffffff;
    }
    .metric-value-row {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }
    .metric-value {
      font-size: 1.85rem;
      font-weight: 700;
      letter-spacing: -0.03em;
      line-height: 1;
      font-variant-numeric: tabular-nums;
    }
    .metric-pill {
      font-size: 0.72rem;
      font-weight: 600;
      padding: 3px 7px;
      border-radius: 5px;
      background: var(--green-bg);
      color: var(--green-text);
      font-variant-numeric: tabular-nums;
    }
    .chart-wrap {
      padding: 20px 18px 14px;
      height: 320px;
      position: relative;
    }
    .tables-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 16px;
    }
    @media (max-width: 1080px) {
      .tables-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }
    @media (max-width: 720px) {
      .tables-grid {
        grid-template-columns: 1fr;
      }
    }
    .panel-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 12px 16px;
      border-bottom: 1px solid var(--border);
      gap: 10px;
    }
    .panel-tabs {
      display: flex;
      align-items: center;
      gap: 12px;
      overflow-x: auto;
      scrollbar-width: none;
      white-space: nowrap;
    }
    .panel-tab {
      appearance: none;
      background: transparent;
      border: 0;
      padding: 4px 0;
      font-size: 0.86rem;
      font-weight: 500;
      color: var(--muted);
      cursor: pointer;
      position: relative;
    }
    .panel-tab:hover {
      color: var(--text);
    }
    .panel-tab.active {
      color: var(--text);
      font-weight: 600;
    }
    .panel-tab.active::after {
      content: '';
      position: absolute;
      left: 0;
      right: 0;
      bottom: -13px;
      height: 2px;
      background: var(--text);
    }
    .panel-col-label {
      font-size: 0.7rem;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--muted);
      font-weight: 600;
    }
    .list-rows {
      padding: 10px 12px;
      display: flex;
      flex-direction: column;
      gap: 6px;
      max-height: 360px;
      overflow-y: auto;
    }
    .list-row {
      position: relative;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 8px 12px;
      border-radius: 6px;
      overflow: hidden;
      min-height: 34px;
      background: rgba(255, 255, 255, 0.015);
    }
    .list-row:hover {
      background: rgba(255, 255, 255, 0.035);
    }
    .list-row-fill {
      position: absolute;
      left: 0;
      top: 0;
      bottom: 0;
      background: var(--bar-fill);
      border-radius: 6px;
      pointer-events: none;
    }
    .list-row-label {
      position: relative;
      z-index: 1;
      font-size: 0.84rem;
      color: var(--text);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .list-row-count {
      position: relative;
      z-index: 1;
      font-size: 0.84rem;
      font-weight: 600;
      color: var(--text);
      font-variant-numeric: tabular-nums;
      flex-shrink: 0;
    }
    .empty-state {
      text-align: center;
      padding: 36px 16px;
      color: var(--muted);
      font-size: 0.84rem;
    }
    .dim-section {
      margin-top: 22px;
    }
    .section-heading {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
      margin-bottom: 10px;
    }
    .section-heading h2 {
      margin: 0;
      font-size: 0.95rem;
      font-weight: 600;
      letter-spacing: -0.01em;
    }
    .section-hint {
      font-size: 0.74rem;
      color: var(--muted);
    }
    .dim-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 16px;
    }
    .dim-grid .list-rows {
      max-height: 300px;
    }
    @media (max-width: 1000px) {
      .dim-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }
    @media (max-width: 640px) {
      .dim-grid {
        grid-template-columns: 1fr;
      }
    }
    .schedule-card {
      margin-bottom: 16px;
    }
    .heatmap-scroll {
      overflow-x: auto;
      padding: 16px 16px 8px;
    }
    .heatmap {
      display: grid;
      grid-template-columns: 52px repeat(24, minmax(22px, 1fr));
      gap: 3px;
      min-width: 720px;
    }
    .heatmap-corner,
    .heatmap-hour-label {
      font-size: 0.62rem;
      color: var(--muted);
      text-align: center;
      padding: 2px 0;
      font-variant-numeric: tabular-nums;
      user-select: none;
    }
    .heatmap-hour-label.major {
      color: #a3a3a3;
    }
    .heatmap-day-label {
      font-size: 0.72rem;
      color: var(--muted);
      display: flex;
      align-items: center;
      padding-right: 6px;
      white-space: nowrap;
      user-select: none;
    }
    .heatmap-day-label.is-peak {
      color: var(--text);
      font-weight: 600;
    }
    .heatmap-cell {
      position: relative;
      aspect-ratio: 1 / 1;
      min-height: 22px;
      border-radius: 4px;
      background: rgba(255, 255, 255, 0.035);
      cursor: default;
      transition: outline-color 0.12s ease, transform 0.12s ease;
    }
    .heatmap-cell:hover {
      outline: 1px solid rgba(255, 255, 255, 0.6);
      outline-offset: -1px;
      transform: scale(1.06);
      z-index: 1;
    }
    .heatmap-cell-value {
      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 0.56rem;
      font-weight: 500;
      font-variant-numeric: tabular-nums;
      color: #ffffff;
      opacity: 0.9;
      pointer-events: none;
    }
    @media (max-width: 860px) {
      .heatmap-cell-value {
        display: none;
      }
    }
    .heatmap-legend {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      flex-wrap: wrap;
      gap: 6px;
      padding: 0 16px 14px;
      font-size: 0.68rem;
      color: var(--muted);
    }
    .heatmap-legend-swatches {
      display: flex;
      gap: 2px;
    }
    .heatmap-legend-swatch {
      width: 16px;
      height: 8px;
      border-radius: 2px;
    }
    .schedule-meta {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .range-btn.danger-btn {
      border-color: rgba(239, 68, 68, 0.38);
      color: #fca5a5;
      background: rgba(239, 68, 68, 0.08);
    }
    .range-btn.danger-btn:hover:not(:disabled) {
      border-color: rgba(239, 68, 68, 0.7);
      color: #fecaca;
      background: rgba(239, 68, 68, 0.16);
    }
    .range-btn:disabled {
      opacity: 0.55;
      cursor: not-allowed;
    }
    .cache-banner {
      background: rgba(16, 185, 129, 0.1);
      border: 1px solid rgba(16, 185, 129, 0.35);
      color: #6ee7b7;
      padding: 10px 14px;
      border-radius: 8px;
      margin-bottom: 16px;
      font-size: 0.82rem;
      display: none;
    }
    .cache-banner.is-error {
      background: rgba(239, 68, 68, 0.1);
      border-color: rgba(239, 68, 68, 0.35);
      color: #fca5a5;
    }
    .schedule-chip {
      font-size: 0.7rem;
      font-weight: 500;
      padding: 3px 9px;
      border-radius: 999px;
      border: 1px solid var(--border);
      background: rgba(255, 255, 255, 0.02);
      color: var(--muted);
      white-space: nowrap;
    }
    .schedule-chip strong {
      color: var(--text);
      font-weight: 600;
      font-variant-numeric: tabular-nums;
    }
    @media (max-width: 640px) {
      .schedule-meta {
        display: none;
      }
    }
  </style>
</head>
<body>
  <div class="container">
    <div class="topbar">
      <div class="title-wrap">
        <div class="title-row">
          <h1>Analytics Portale FITeT</h1>
          <span class="gdpr-badge">GDPR • Zero Cookie / Zero IP</span>
        </div>
        <p class="subtitle" id="periodLabel">Caricamento statistiche...</p>
      </div>
      <div class="controls">
        <button class="range-btn active" data-days="30" id="btn30">Dal 4 Nov</button>
        <button class="range-btn" data-days="7" id="btn7">Ultimi 7 giorni</button>
        <button class="range-btn" id="btnRefresh">Aggiorna</button>
        <button class="range-btn danger-btn" id="btnClearCache" title="Svuota cache server, Supabase e forza il refresh di localStorage/sessionStorage dei client">Svuota cache</button>
      </div>
    </div>

    <div class="warn-banner" id="configWarn"></div>
    <div class="cache-banner" id="cacheStatusBanner"></div>

    <div class="card main-card">
      <div class="metric-tabs">
        <button class="metric-tab active" data-metric="visitors" id="tabVisitors" style="--metric-color: #0070f3;">
          <div class="metric-label-row">
            <div class="metric-label"><span class="metric-dot"></span>Visitatori</div>
            <span class="metric-toggle-chip" data-chip="visitors">Attivo</span>
          </div>
          <div class="metric-value-row">
            <span class="metric-value" id="kpiVisitors">-</span>
            <span class="metric-pill" id="kpiVisitorsAvg">-</span>
          </div>
        </button>
        <button class="metric-tab" data-metric="pages" id="tabPages" style="--metric-color: #38bdf8;">
          <div class="metric-label-row">
            <div class="metric-label"><span class="metric-dot"></span>Pagine Viste</div>
            <span class="metric-toggle-chip" data-chip="pages">+ Sovrapponi</span>
          </div>
          <div class="metric-value-row">
            <span class="metric-value" id="kpiPages">-</span>
            <span class="metric-pill" id="kpiPagesAvg">-</span>
          </div>
        </button>
        <button class="metric-tab" data-metric="clicks" id="tabClicks" style="--metric-color: #10b981;">
          <div class="metric-label-row">
            <div class="metric-label"><span class="metric-dot"></span>Click</div>
            <span class="metric-toggle-chip" data-chip="clicks">+ Sovrapponi</span>
          </div>
          <div class="metric-value-row">
            <span class="metric-value" id="kpiClicks">-</span>
            <span class="metric-pill" id="kpiClicksAvg">-</span>
          </div>
        </button>
      </div>
      <div class="chart-toolbar">
        <span class="chart-toolbar-hint">Clicca più schede per sovrapporre i grafici</span>
        <div class="chart-toolbar-actions">
          <button type="button" class="chart-tool-btn" id="btnOverlayAll">Sovrapposti (Tutti)</button>
          <button type="button" class="chart-tool-btn" id="btnScaleMode" title="Adatta le scale verticali per confrontare gli andamenti relativi">Scala unica</button>
        </div>
      </div>
      <div class="chart-wrap">
        <canvas id="trendChart"></canvas>
      </div>
    </div>

    <div class="dim-section">
      <div class="section-heading">
        <h2>Orari e giorni</h2>
        <span class="section-hint">Quando gli utenti visitano e aprono più pagine · fuso Europe/Rome</span>
      </div>
      <div class="card schedule-card">
        <div class="panel-header">
          <div class="panel-tabs">
            <button class="panel-tab active" type="button" data-schedule-metric="pages" id="schedTabPages">Pagine viste</button>
            <button class="panel-tab" type="button" data-schedule-metric="visitors" id="schedTabVisitors">Visitatori</button>
            <button class="panel-tab" type="button" data-schedule-metric="clicks" id="schedTabClicks">Click</button>
          </div>
          <div class="schedule-meta">
            <span class="schedule-chip" id="schedPeakHour">Ora di punta <strong>-</strong></span>
            <span class="schedule-chip" id="schedPeakDay">Giorno di punta <strong>-</strong></span>
          </div>
        </div>
        <div class="heatmap-scroll">
          <div class="heatmap" id="scheduleHeatmap">
            <div class="empty-state">Caricamento...</div>
          </div>
        </div>
        <div class="heatmap-legend">
          <span>Meno</span>
          <div class="heatmap-legend-swatches" id="scheduleLegend"></div>
          <span>Più</span>
          <span id="scheduleLegendLabel" style="margin-left: 8px;"></span>
        </div>
      </div>
    </div>

    <div class="tables-grid">
      <div class="card">
        <div class="panel-header">
          <div class="panel-tabs">
            <button class="panel-tab active" type="button">Pagine</button>
          </div>
          <span class="panel-col-label">Visite</span>
        </div>
        <div class="list-rows" id="pagesList">
          <div class="empty-state">Caricamento...</div>
        </div>
      </div>

      <div class="card">
        <div class="panel-header">
          <div class="panel-tabs">
            <button class="panel-tab active" type="button" id="tabTrafficSource">Sorgente</button>
            <button class="panel-tab" type="button" id="tabTrafficMedium">Canale</button>
            <button class="panel-tab" type="button" id="tabTrafficReferrer">Referrer</button>
            <button class="panel-tab" type="button" id="tabTrafficLanding">Landing</button>
          </div>
          <span class="panel-col-label" id="trafficColLabel">Accessi</span>
        </div>
        <div class="list-rows" id="trafficList">
          <div class="empty-state">Caricamento...</div>
        </div>
      </div>

      <div class="card">
        <div class="panel-header">
          <div class="panel-tabs">
            <button class="panel-tab active" type="button" data-right-tab="clicks" id="tabRightClicks">Click</button>
            <button class="panel-tab" type="button" data-right-tab="flows" id="tabRightFlows">Flussi</button>
          </div>
          <span class="panel-col-label" id="rightColLabel">Click</span>
        </div>
        <div class="list-rows" id="rightList">
          <div class="empty-state">Caricamento...</div>
        </div>
      </div>
    </div>

    <div class="dim-section">
      <div class="section-heading">
        <h2>Utenti</h2>
        <span class="section-hint" id="dimHint"></span>
      </div>
      <div class="dim-grid">
        <div class="card">
          <div class="panel-header">
            <div class="panel-tabs">
              <button class="panel-tab active" type="button">Paese</button>
            </div>
            <span class="panel-col-label">Visitatori</span>
          </div>
          <div class="list-rows" id="countriesList">
            <div class="empty-state">Caricamento...</div>
          </div>
        </div>

        <div class="card">
          <div class="panel-header">
            <div class="panel-tabs">
              <button class="panel-tab active" type="button">Dispositivo</button>
            </div>
            <span class="panel-col-label">Visitatori</span>
          </div>
          <div class="list-rows" id="devicesList">
            <div class="empty-state">Caricamento...</div>
          </div>
        </div>

        <div class="card">
          <div class="panel-header">
            <div class="panel-tabs">
              <button class="panel-tab active" type="button">Sistema operativo</button>
            </div>
            <span class="panel-col-label">Visitatori</span>
          </div>
          <div class="list-rows" id="osList">
            <div class="empty-state">Caricamento...</div>
          </div>
        </div>

        <div class="card">
          <div class="panel-header">
            <div class="panel-tabs">
              <button class="panel-tab active" type="button">Browser</button>
            </div>
            <span class="panel-col-label">Visitatori</span>
          </div>
          <div class="list-rows" id="browsersList">
            <div class="empty-state">Caricamento...</div>
          </div>
        </div>

        <div class="card">
          <div class="panel-header">
            <div class="panel-tabs">
              <button class="panel-tab active" type="button">Modalità</button>
            </div>
            <span class="panel-col-label">Visitatori</span>
          </div>
          <div class="list-rows" id="modesList">
            <div class="empty-state">Caricamento...</div>
          </div>
        </div>
      </div>
    </div>
  </div>

  <script>
    let currentDays = 30;
    const ALL_METRICS = ['visitors', 'pages', 'clicks'];
    let activeMetrics = new Set(['visitors']);
    let separateScales = false;
    let activeRightTab = 'clicks';
    let activeTrafficTab = 'source';
    let lastData = null;
    let trendChart = null;

    const IT_MONTHS = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];

    const METRIC_CONFIGS = {
      visitors: { label: 'Visitatori Unici', color: '#0070f3', fillTop: 'rgba(0, 112, 243, 0.22)', fillMultiTop: 'rgba(0, 112, 243, 0.12)' },
      pages: { label: 'Pagine Viste', color: '#38bdf8', fillTop: 'rgba(56, 189, 248, 0.18)', fillMultiTop: 'rgba(56, 189, 248, 0.10)' },
      clicks: { label: 'Click Utenti', color: '#10b981', fillTop: 'rgba(16, 185, 129, 0.18)', fillMultiTop: 'rgba(16, 185, 129, 0.10)' },
    };

    let activeScheduleMetric = 'pages';
    const SCHEDULE_CONFIGS = {
      pages: { label: 'Pagine viste', rgb: '56, 189, 248' },
      visitors: { label: 'Visitatori', rgb: '0, 112, 243' },
      clicks: { label: 'Click', rgb: '16, 185, 129' },
    };
    const WEEKDAY_LABELS = ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom'];
    const WEEKDAY_FULL = ['Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato', 'Domenica'];

    function syncMetricTabsUI() {
      document.querySelectorAll('.metric-tab').forEach((el) => {
        const key = el.dataset.metric;
        const isActive = activeMetrics.has(key);
        el.classList.toggle('active', isActive);
        const chip = el.querySelector('[data-chip]');
        if (chip) {
          chip.textContent = isActive ? 'Attivo' : '+ Sovrapponi';
        }
      });
      const allActive = ALL_METRICS.every((m) => activeMetrics.has(m));
      const btnOverlayAll = document.getElementById('btnOverlayAll');
      if (btnOverlayAll) {
        btnOverlayAll.classList.toggle('active', allActive);
        btnOverlayAll.textContent = allActive ? 'Tutti attivi' : 'Sovrapposti (Tutti)';
      }
      const btnScaleMode = document.getElementById('btnScaleMode');
      if (btnScaleMode) {
        btnScaleMode.classList.toggle('active', separateScales);
        btnScaleMode.textContent = separateScales ? 'Scala adattata' : 'Scala unica';
      }
    }

    function escapeHtml(str) {
      return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    function formatShortDate(iso) {
      const parts = String(iso || '').split('-');
      if (parts.length !== 3) return iso;
      const day = parseInt(parts[2], 10);
      const monthIdx = parseInt(parts[1], 10) - 1;
      const monthLabel = IT_MONTHS[monthIdx] || parts[1];
      return day + ' ' + monthLabel;
    }

    function renderTrendChart() {
      if (!lastData || typeof Chart === 'undefined') return;
      const series = lastData.dailySeries || [];
      const canvas = document.getElementById('trendChart');
      const ctx2d = canvas.getContext('2d');
      if (trendChart) trendChart.destroy();

      const selectedKeys = ALL_METRICS.filter((k) => activeMetrics.has(k));
      const isMulti = selectedKeys.length > 1;
      const lastIdx = series.length - 1;

      const datasets = selectedKeys.map((key) => {
        const cfg = METRIC_CONFIGS[key];
        const gradient = ctx2d.createLinearGradient(0, 0, 0, 290);
        gradient.addColorStop(0, isMulti ? cfg.fillMultiTop : cfg.fillTop);
        gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
        const values = series.map((d) => Number(d[key]) || 0);

        return {
          label: cfg.label,
          data: values,
          yAxisID: separateScales && isMulti ? 'y_' + key : 'y',
          borderColor: cfg.color,
          backgroundColor: gradient,
          fill: true,
          tension: 0.25,
          borderWidth: 2,
          pointRadius: values.map((_, idx) => (idx === lastIdx ? 3.5 : 0)),
          pointHoverRadius: 5,
          pointBackgroundColor: cfg.color,
          segment: {
            borderDash: (segCtx) => (segCtx.p1DataIndex === lastIdx ? [5, 5] : undefined),
          },
        };
      });

      const scales = {
        x: {
          border: { display: false },
          grid: { display: false },
          ticks: {
            color: '#737373',
            maxRotation: 0,
            autoSkip: true,
            font: { size: 11 },
          },
        },
      };

      if (separateScales && isMulti) {
        selectedKeys.forEach((key, idx) => {
          scales['y_' + key] = {
            type: 'linear',
            display: idx === 0 || idx === selectedKeys.length - 1,
            position: idx === 0 ? 'left' : 'right',
            beginAtZero: true,
            border: { display: false },
            grid: {
              drawOnChartArea: idx === 0,
              color: 'rgba(255, 255, 255, 0.07)',
            },
            ticks: {
              color: METRIC_CONFIGS[key].color,
              precision: 0,
              maxTicksLimit: 5,
              font: { size: 11 },
            },
          };
        });
      } else {
        scales.y = {
          beginAtZero: true,
          border: { display: false },
          grid: { color: 'rgba(255, 255, 255, 0.07)' },
          ticks: {
            color: '#737373',
            precision: 0,
            maxTicksLimit: 5,
            font: { size: 11 },
          },
        };
      }

      trendChart = new Chart(canvas, {
        type: 'line',
        data: {
          labels: series.map((d) => formatShortDate(d.date)),
          datasets,
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: { display: false },
            tooltip: {
              backgroundColor: '#111111',
              borderColor: '#333333',
              borderWidth: 1,
              titleColor: '#ededed',
              bodyColor: '#ededed',
              padding: 10,
              displayColors: true,
              usePointStyle: true,
              boxWidth: 8,
              boxHeight: 8,
              callbacks: {
                title: (items) => {
                  const idx = items[0] ? items[0].dataIndex : -1;
                  const iso = idx >= 0 && series[idx] ? series[idx].date : '';
                  const label = formatShortDate(iso);
                  return idx === lastIdx ? label + ' (in corso)' : label;
                },
              },
            },
          },
          scales,
        },
      });
    }

    function renderBarList(containerId, items, emptyMessage) {
      const container = document.getElementById(containerId);
      if (!items || items.length === 0) {
        container.innerHTML = '<div class="empty-state">' + escapeHtml(emptyMessage) + '</div>';
        return;
      }

      const top = items.slice(0, 12);
      const maxCount = Math.max(...top.map((i) => i.count), 1);

      container.innerHTML = top.map((item) => {
        const pct = Math.max(3, Math.round((item.count / maxCount) * 100));
        return (
          '<div class="list-row" title="' + escapeHtml(item.label) + '">' +
            '<div class="list-row-fill" style="width:' + pct + '%"></div>' +
            '<span class="list-row-label">' + escapeHtml(item.label) + '</span>' +
            '<span class="list-row-count">' + Number(item.count).toLocaleString('it-IT') + '</span>' +
          '</div>'
        );
      }).join('');
    }

    function countryLabel(code) {
      const cc = String(code || '').toUpperCase();
      if (!/^[A-Z]{2}$/.test(cc)) return code || 'Sconosciuto';
      let flag = '';
      try {
        flag = String.fromCodePoint.apply(null, cc.split('').map(function (c) { return 127397 + c.charCodeAt(0); }));
      } catch (_) {
        flag = '';
      }
      let name = cc;
      try {
        name = new Intl.DisplayNames(['it'], { type: 'region' }).of(cc) || cc;
      } catch (_) {}
      return (flag ? flag + ' ' : '') + name;
    }

    function renderDimensions(data) {
      const dims = data.dimensions || {};
      const toItems = function (list, labelFn) {
        return (list || []).map(function (item) {
          return { label: labelFn ? labelFn(item.target) : item.target, count: item.count };
        });
      };

      renderBarList('countriesList', toItems(dims.countries, countryLabel), 'Nessun dato geografico nel periodo.');
      renderBarList('devicesList', toItems(dims.devices), 'Nessun dato sui dispositivi nel periodo.');
      renderBarList('osList', toItems(dims.operatingSystems), 'Nessun dato sui sistemi operativi nel periodo.');
      renderBarList('browsersList', toItems(dims.browsers), 'Nessun dato sui browser nel periodo.');
      renderBarList('modesList', toItems(dims.modes), 'Nessun dato sulla modalità di utilizzo nel periodo.');

      const hint = document.getElementById('dimHint');
      const tracked = Number(dims.trackedVisitors || 0);
      if (tracked <= 0) {
        hint.textContent = 'Nessun visitatore profilato: applica supabase/analytics_dimensions.sql su Supabase per attivare queste metriche.';
        return;
      }
      const totalVisitors = Number((data.totals && data.totals.visitors) || 0);
      const pct = totalVisitors > 0 ? Math.min(100, Math.round((tracked / totalVisitors) * 100)) : 100;
      let text = 'Base: ' + tracked.toLocaleString('it-IT') + ' visitatori profilati (' + pct + '% dei visitatori unici)';
      if (!(dims.countries || []).length) {
        text += ' • paese non disponibile (header di geolocalizzazione assente, es. in locale)';
      }
      hint.textContent = text;
    }

    function compactNumber(value) {
      const n = Number(value) || 0;
      if (n >= 10000) return Math.round(n / 1000) + 'k';
      if (n >= 1000) return (n / 1000).toFixed(1).replace('.', ',') + 'k';
      return String(n);
    }

    function setScheduleHint(text) {
      const hint = document.getElementById('scheduleLegendLabel');
      if (hint) hint.textContent = text;
    }

    function renderSchedule() {
      const host = document.getElementById('scheduleHeatmap');
      if (!host || !lastData || !lastData.hourlySchedule) return;

      const sched = lastData.hourlySchedule;
      const cfg = SCHEDULE_CONFIGS[activeScheduleMetric] || SCHEDULE_CONFIGS.pages;
      const values = (sched.heatmap && sched.heatmap[activeScheduleMetric]) || new Array(168).fill(0);
      const byHour = (sched.byHour && sched.byHour[activeScheduleMetric]) || [];
      const byWeekday = (sched.byWeekday && sched.byWeekday[activeScheduleMetric]) || [];

      document.querySelectorAll('[data-schedule-metric]').forEach((el) => {
        el.classList.toggle('active', el.dataset.scheduleMetric === activeScheduleMetric);
      });

      const total = values.reduce((sum, value) => sum + (Number(value) || 0), 0);
      const max = Math.max.apply(null, values.concat([1]));

      let peakHour = 0;
      let peakHourValue = 0;
      byHour.forEach((value, hour) => {
        if (Number(value) > peakHourValue) {
          peakHourValue = Number(value);
          peakHour = hour;
        }
      });
      let peakDay = 0;
      let peakDayValue = 0;
      byWeekday.forEach((value, weekday) => {
        if (Number(value) > peakDayValue) {
          peakDayValue = Number(value);
          peakDay = weekday;
        }
      });

      const peakHourEl = document.getElementById('schedPeakHour');
      const peakDayEl = document.getElementById('schedPeakDay');
      if (total <= 0) {
        if (peakHourEl) peakHourEl.innerHTML = 'Ora di punta <strong>-</strong>';
        if (peakDayEl) peakDayEl.innerHTML = 'Giorno di punta <strong>-</strong>';
      } else {
        const hourLabel = String(peakHour).padStart(2, '0') + ':00';
        if (peakHourEl) peakHourEl.innerHTML = 'Ora di punta <strong>' + hourLabel + '</strong>';
        if (peakDayEl) peakDayEl.innerHTML = 'Giorno di punta <strong>' + WEEKDAY_LABELS[peakDay] + '</strong>';
      }

      if (sched.tableMissing) {
        setScheduleHint('Tabella oraria non attiva: esegui supabase/hourly_analytics.sql su Supabase.');
        host.innerHTML = '<div class="empty-state">Tabella oraria non attiva su Supabase. Esegui <code>supabase/hourly_analytics.sql</code> nel SQL Editor di Supabase per iniziare a registrare orari e giorni.</div>';
        return;
      } else if (!sched.available) {
        setScheduleHint('Nessun dato orario ancora: i conteggi iniziano con la migrazione oraria.');
        host.innerHTML = '<div class="empty-state">Nessun dato orario ancora disponibile: i conteggi iniziano da quando viene eseguita la migrazione <code>supabase/hourly_analytics.sql</code>.</div>';
        return;
      } else if (total <= 0) {
        setScheduleHint('Nessun ' + cfg.label.toLowerCase() + ' registrato nel periodo selezionato.');
      } else {
        const days = Math.max(1, Number(sched.days) || 1);
        const weekdayCount = Math.max(
          1,
          Number((sched.weekdayDayCounts && sched.weekdayDayCounts[peakDay]) || 1)
        );
        const avgHour = peakHourValue / days;
        const avgDay = peakDayValue / weekdayCount;
        setScheduleHint(
          'Europe/Rome · media ' + cfg.label.toLowerCase() + ': ' +
          avgHour.toFixed(1).replace('.', ',') + '/ora alle ' + String(peakHour).padStart(2, '0') + ':00 · ' +
          avgDay.toFixed(1).replace('.', ',') + '/' + WEEKDAY_LABELS[peakDay].toLowerCase()
        );
      }

      const legend = document.getElementById('scheduleLegend');
      if (legend) {
        legend.innerHTML = [0.08, 0.24, 0.44, 0.64, 0.9].map(function (alpha) {
          return '<span class="heatmap-legend-swatch" style="background: rgba(' + cfg.rgb + ', ' + alpha + ')"></span>';
        }).join('');
      }

      let html = '<div class="heatmap-corner"></div>';
      for (let hour = 0; hour < 24; hour += 1) {
        html += '<div class="heatmap-hour-label' + (hour % 6 === 0 ? ' major' : '') + '">' +
          String(hour).padStart(2, '0') + '</div>';
      }
      for (let weekday = 0; weekday < 7; weekday += 1) {
        html += '<div class="heatmap-day-label' + (weekday === peakDay && total > 0 ? ' is-peak' : '') + '">' +
          WEEKDAY_LABELS[weekday] + '</div>';
        for (let hour = 0; hour < 24; hour += 1) {
          const value = Number(values[weekday * 24 + hour]) || 0;
          const alpha = value > 0 ? 0.14 + 0.78 * Math.pow(value / max, 0.6) : 0;
          const style = value > 0 ? ' style="background: rgba(' + cfg.rgb + ', ' + alpha.toFixed(3) + ')"' : '';
          const hourLabel = String(hour).padStart(2, '0') + ':00-' + String(hour).padStart(2, '0') + ':59';
          const label = WEEKDAY_FULL[weekday] + ' ' + hourLabel + ' — ' +
            value.toLocaleString('it-IT') + ' ' + cfg.label.toLowerCase();
          html += '<div class="heatmap-cell" role="img" aria-label="' + escapeHtml(label) + '"' +
            ' title="' + escapeHtml(label) + '"' + style + '>' +
            (value > 0 ? '<span class="heatmap-cell-value">' + compactNumber(value) + '</span>' : '') +
            '</div>';
        }
      }
      host.innerHTML = html;
    }

    function formatSourceLabel(src) {
      const s = String(src || '').toLowerCase();
      if (s === 'direct') return 'Diretto / Segnalibri';
      if (s === 'google') return 'Google Search';
      if (s === 'bing') return 'Bing Search';
      if (s === 'yahoo') return 'Yahoo Search';
      if (s === 'duckduckgo') return 'DuckDuckGo';
      if (s === 'facebook') return 'Facebook';
      if (s === 'instagram') return 'Instagram';
      if (s === 'whatsapp') return 'WhatsApp';
      if (s === 'telegram') return 'Telegram';
      if (s === 't.co' || s === 'twitter' || s === 'x') return 'X (Twitter)';
      if (s === 'chatgpt.com') return 'ChatGPT';
      return src;
    }

    function formatMediumLabel(med) {
      const m = String(med || '').toLowerCase();
      if (m === 'direct') return 'Diretto';
      if (m === 'organic') return 'Ricerca organica';
      if (m === 'social') return 'Social media';
      if (m === 'referral') return 'Referral / Link esterno';
      if (m === 'messaging') return 'Messaggistica';
      if (m === 'cpc' || m === 'ads') return 'Campagna (ADV)';
      if (m === 'email') return 'Email';
      return med;
    }

    function renderTrafficPanel() {
      if (!lastData) return;
      const ts = lastData.trafficSources || {};

      document.getElementById('tabTrafficSource').classList.toggle('active', activeTrafficTab === 'source');
      document.getElementById('tabTrafficMedium').classList.toggle('active', activeTrafficTab === 'medium');
      document.getElementById('tabTrafficReferrer').classList.toggle('active', activeTrafficTab === 'referrer');
      document.getElementById('tabTrafficLanding').classList.toggle('active', activeTrafficTab === 'landing');

      let items = [];
      let emptyMsg = 'Nessun dato registrato nel periodo.';

      if (activeTrafficTab === 'source') {
        items = (ts.sources || []).map((s) => ({ label: formatSourceLabel(s.target), count: s.count }));
        emptyMsg = 'Nessuna sorgente registrata nel periodo.';
      } else if (activeTrafficTab === 'medium') {
        items = (ts.mediums || []).map((m) => ({ label: formatMediumLabel(m.target), count: m.count }));
        emptyMsg = 'Nessun canale registrato nel periodo.';
      } else if (activeTrafficTab === 'referrer') {
        items = (ts.referrers || []).map((r) => ({ label: r.target, count: r.count }));
        emptyMsg = 'Nessun referrer registrato nel periodo.';
      } else if (activeTrafficTab === 'landing') {
        items = (ts.landingPaths || []).map((l) => ({ label: l.target, count: l.count }));
        emptyMsg = 'Nessuna landing page registrata nel periodo.';
      }

      renderBarList('trafficList', items, emptyMsg);
    }

    function renderRightPanel() {
      if (!lastData) return;
      document.getElementById('tabRightClicks').classList.toggle('active', activeRightTab === 'clicks');
      document.getElementById('tabRightFlows').classList.toggle('active', activeRightTab === 'flows');
      document.getElementById('rightColLabel').textContent = activeRightTab === 'clicks' ? 'Click' : 'Passaggi';

      if (activeRightTab === 'clicks') {
        const clickItems = (lastData.topClicks || []).map((c) => ({ label: c.target, count: c.count }));
        renderBarList('rightList', clickItems, 'Nessun click registrato nel periodo.');
      } else {
        const flowItems = (lastData.clickFlows || []).map((f) => ({
          label: f.from + ' → ' + f.to,
          count: f.count,
        }));
        renderBarList('rightList', flowItems, 'Nessun flusso registrato nel periodo.');
      }
    }

    function renderAll() {
      if (!lastData) return;
      const data = lastData;

      document.getElementById('periodLabel').textContent =
        formatShortDate(data.startDate) + ' → ' + formatShortDate(data.endDate) + ' (in corso) • ' + data.rangeDays + ' giorni';

      document.getElementById('kpiVisitors').textContent = (data.totals.visitors || 0).toLocaleString('it-IT');
      document.getElementById('kpiVisitorsAvg').textContent = (data.totals.avgVisitorsPerDay || 0) + '/g';
      document.getElementById('kpiPages').textContent = (data.totals.pages || 0).toLocaleString('it-IT');
      document.getElementById('kpiPagesAvg').textContent = (data.totals.avgPagesPerDay || 0) + '/g';
      document.getElementById('kpiClicks').textContent = (data.totals.clicks || 0).toLocaleString('it-IT');
      document.getElementById('kpiClicksAvg').textContent = (data.totals.avgClicksPerDay || 0) + '/g';

      renderTrendChart();
      renderSchedule();

      const pageItems = (data.topPages || []).map((p) => ({ label: p.target, count: p.count }));
      renderBarList('pagesList', pageItems, 'Nessuna pagina registrata nel periodo.');
      renderTrafficPanel();
      renderRightPanel();
      renderDimensions(data);
    }

    async function loadAnalytics(days) {
      currentDays = days;
      document.getElementById('btn7').classList.toggle('active', days === 7);
      document.getElementById('btn30').classList.toggle('active', days === 30);

      try {
        const res = await fetch('/api/analytics?days=' + days, { cache: 'no-store' });
        if (!res.ok) {
          let detail = 'HTTP ' + res.status;
          try {
            const errJson = await res.json();
            if (errJson && errJson.error) detail += ' - ' + errJson.error;
          } catch (_) {}
          throw new Error(detail);
        }
        lastData = await res.json();

        const warnEl = document.getElementById('configWarn');
        if (!lastData.configured) {
          warnEl.style.display = 'block';
          warnEl.textContent = 'Modalità fallback in memoria: configura SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY e applica supabase/daily_analytics.sql + supabase/hourly_analytics.sql per la persistenza su Postgres.';
        } else {
          warnEl.style.display = 'none';
        }

        renderAll();
      } catch (err) {
        document.getElementById('periodLabel').textContent = 'Errore nel caricamento dei dati: ' + err.message;
      }
    }

    document.querySelectorAll('.metric-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.metric || 'visitors';
        if (activeMetrics.has(key)) {
          if (activeMetrics.size > 1) {
            activeMetrics.delete(key);
          }
        } else {
          activeMetrics.add(key);
        }
        syncMetricTabsUI();
        renderTrendChart();
      });
    });

    document.getElementById('btnOverlayAll').addEventListener('click', () => {
      const allActive = ALL_METRICS.every((m) => activeMetrics.has(m));
      if (allActive) {
        activeMetrics = new Set(['visitors']);
      } else {
        activeMetrics = new Set(ALL_METRICS);
      }
      syncMetricTabsUI();
      renderTrendChart();
    });

    document.getElementById('btnScaleMode').addEventListener('click', () => {
      separateScales = !separateScales;
      syncMetricTabsUI();
      renderTrendChart();
    });

    syncMetricTabsUI();

    document.getElementById('tabRightClicks').addEventListener('click', () => {
      activeRightTab = 'clicks';
      renderRightPanel();
    });
    document.getElementById('tabRightFlows').addEventListener('click', () => {
      activeRightTab = 'flows';
      renderRightPanel();
    });

    document.getElementById('tabTrafficSource').addEventListener('click', () => {
      activeTrafficTab = 'source';
      renderTrafficPanel();
    });
    document.getElementById('tabTrafficMedium').addEventListener('click', () => {
      activeTrafficTab = 'medium';
      renderTrafficPanel();
    });
    document.getElementById('tabTrafficReferrer').addEventListener('click', () => {
      activeTrafficTab = 'referrer';
      renderTrafficPanel();
    });
    document.getElementById('tabTrafficLanding').addEventListener('click', () => {
      activeTrafficTab = 'landing';
      renderTrafficPanel();
    });

    document.getElementById('btn7').addEventListener('click', () => loadAnalytics(7));
    document.getElementById('btn30').addEventListener('click', () => loadAnalytics(30));
    document.getElementById('btnRefresh').addEventListener('click', () => loadAnalytics(currentDays));

    document.getElementById('btnClearCache').addEventListener('click', async () => {
      const ok = window.confirm(
        'Svuotare TUTTA la cache (Server RAM/disco + Supabase HTML + flag di aggiornamento localStorage/sessionStorage per tutti gli utenti)?'
      );
      if (!ok) return;

      const btn = document.getElementById('btnClearCache');
      const banner = document.getElementById('cacheStatusBanner');
      btn.disabled = true;
      btn.textContent = 'Svuotamento...';
      banner.style.display = 'none';
      banner.classList.remove('is-error');

      try {
        const res = await fetch('/api/admin/clear-cache', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ reason: 'Aggiornamento classifiche da Admin' }),
          cache: 'no-store',
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
          throw new Error(data.error || ('HTTP ' + res.status));
        }
        const supaCount = Number(data.supabaseDeleted || 0).toLocaleString('it-IT');
        const ver = data.cacheVersion && data.cacheVersion.version ? data.cacheVersion.version : '-';
        banner.textContent =
          'Cache svuotata con successo! Rimosse ' + supaCount +
          ' voci HTML da Supabase, pulita cache server e aggiornato il flag client (v.' + ver +
          '): al prossimo accesso tutti i browser aggiorneranno localStorage e sessionStorage.';
        banner.style.display = 'block';
      } catch (err) {
        banner.textContent = 'Errore svuotamento cache: ' + (err && err.message ? err.message : String(err));
        banner.classList.add('is-error');
        banner.style.display = 'block';
      } finally {
        btn.disabled = false;
        btn.textContent = 'Svuota cache';
      }
    });

    document.querySelectorAll('[data-schedule-metric]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeScheduleMetric = btn.dataset.scheduleMetric || 'pages';
        renderSchedule();
      });
    });

    loadAnalytics(30);
  </script>
</body>
</html>`;
}
