/**
 * Dashboard HTML Template
 *
 * Complete inline HTML/CSS/JS page for the SnipSnip real-time dashboard.
 * Dark terminal aesthetic, Chart.js via CDN, SSE for live updates.
 */

export function getDashboardHTML(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>SnipSnip Dashboard</title>
<script src="https://cdn.jsdelivr.net/npm/chart.js@4"></script>
<style>
  :root {
    --bg: #06060b;
    --surface: rgba(14, 14, 22, 0.75);
    --surface2: rgba(22, 22, 34, 0.6);
    --border: rgba(60, 60, 90, 0.35);
    --border-glow: rgba(108, 99, 255, 0.25);
    --text: #e4e4f0;
    --text-dim: #7878a0;
    --accent: #7c6cff;
    --accent2: #00e4b8;
    --accent3: #ff5c5c;
    --accent4: #ffe066;
    --green: #00e4b8;
    --red: #ff5c5c;
    --glass-blur: 16px;
    --glow-sm: 0 0 12px rgba(108, 99, 255, 0.12);
    --glow-md: 0 0 24px rgba(108, 99, 255, 0.18);
    --glow-accent2: 0 0 20px rgba(0, 228, 184, 0.15);
  }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    background: var(--bg);
    background-image:
      radial-gradient(ellipse at 20% 50%, rgba(108, 99, 255, 0.03) 0%, transparent 50%),
      radial-gradient(ellipse at 80% 20%, rgba(0, 228, 184, 0.02) 0%, transparent 40%);
    color: var(--text);
    font-family: 'SF Mono', 'Fira Code', 'JetBrains Mono', 'Cascadia Code', monospace;
    font-size: 14px;
    line-height: 1.6;
    min-height: 100vh;
  }
  .container {
    max-width: 1400px;
    margin: 0 auto;
    padding: 24px;
  }

  /* Glass Panel Base */
  .glass {
    background: var(--surface);
    backdrop-filter: blur(var(--glass-blur));
    -webkit-backdrop-filter: blur(var(--glass-blur));
    border: 1px solid var(--border);
    border-radius: 12px;
    transition: border-color 0.3s ease, box-shadow 0.3s ease;
  }
  .glass:hover {
    border-color: var(--border-glow);
    box-shadow: var(--glow-sm);
  }

  /* Header */
  .header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 18px 28px;
    margin-bottom: 24px;
  }
  .header h1 {
    font-size: 18px;
    font-weight: 700;
    color: var(--accent);
    letter-spacing: 3px;
    text-shadow: 0 0 20px rgba(124, 108, 255, 0.3);
  }
  .header h1 span { color: var(--text-dim); font-weight: 400; letter-spacing: 1px; }
  .status {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 12px;
    color: var(--text-dim);
  }
  .status-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--red);
    transition: background 0.3s, box-shadow 0.3s;
  }
  .status-dot.connected {
    background: var(--green);
    box-shadow: 0 0 8px var(--green), 0 0 16px rgba(0, 228, 184, 0.3);
    animation: pulse 2s ease-in-out infinite;
  }

  /* Hero Stats */
  .hero-grid {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 16px;
    margin-bottom: 24px;
  }
  .hero-card {
    padding: 22px 16px;
    text-align: center;
    position: relative;
    overflow: hidden;
  }
  .hero-card::before {
    content: '';
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    height: 1px;
    background: linear-gradient(90deg, transparent, var(--accent), transparent);
    opacity: 0;
    transition: opacity 0.3s;
  }
  .hero-card:hover::before { opacity: 1; }
  .hero-card:hover { box-shadow: var(--glow-md); }
  .hero-card .label {
    font-size: 10px;
    text-transform: uppercase;
    letter-spacing: 2px;
    color: var(--text-dim);
    margin-bottom: 10px;
  }
  .hero-card .value {
    font-size: 30px;
    font-weight: 700;
    color: var(--accent2);
    text-shadow: 0 0 16px rgba(0, 228, 184, 0.25);
    transition: text-shadow 0.3s;
  }
  .hero-card:hover .value {
    text-shadow: 0 0 24px rgba(0, 228, 184, 0.4);
  }
  .hero-card .sub {
    font-size: 11px;
    color: var(--text-dim);
    margin-top: 6px;
  }

  /* Charts Row */
  .charts-row {
    display: grid;
    grid-template-columns: 2fr 1fr;
    gap: 16px;
    margin-bottom: 24px;
  }
  .chart-card {
    padding: 22px;
  }
  .chart-card h3 {
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 1.5px;
    color: var(--text-dim);
    margin-bottom: 16px;
  }
  .chart-wrapper {
    position: relative;
    width: 100%;
    height: 250px;
  }

  /* Tables */
  .table-card {
    padding: 22px;
    margin-bottom: 20px;
    overflow-x: auto;
  }
  .table-card h3 {
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 1.5px;
    color: var(--text-dim);
    margin-bottom: 14px;
  }
  table {
    width: 100%;
    border-collapse: collapse;
  }
  th, td {
    padding: 10px 14px;
    text-align: left;
    border-bottom: 1px solid rgba(60, 60, 90, 0.2);
    font-size: 13px;
  }
  th {
    color: var(--text-dim);
    font-size: 10px;
    text-transform: uppercase;
    letter-spacing: 1.5px;
    font-weight: 600;
  }
  td { color: var(--text); }
  tr { transition: background 0.2s; }
  tr:hover td { background: rgba(108, 99, 255, 0.04); }
  .num { text-align: right; font-variant-numeric: tabular-nums; }
  .cost { color: var(--accent2); }
  .tokens { color: var(--accent); }

  /* Live Feed */
  .feed-card {
    padding: 22px;
    margin-bottom: 20px;
  }
  .feed-card h3 {
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 1.5px;
    color: var(--text-dim);
    margin-bottom: 14px;
  }
  .feed {
    max-height: 300px;
    overflow-y: auto;
    font-size: 12px;
    scrollbar-width: thin;
    scrollbar-color: var(--border) transparent;
  }
  .feed::-webkit-scrollbar { width: 4px; }
  .feed::-webkit-scrollbar-track { background: transparent; }
  .feed::-webkit-scrollbar-thumb { background: var(--border); border-radius: 2px; }
  .feed-entry {
    padding: 10px 14px;
    border-left: 2px solid var(--border);
    margin-bottom: 6px;
    background: var(--surface2);
    border-radius: 0 6px 6px 0;
    animation: slideIn 0.3s ease;
    transition: border-color 0.2s, background 0.2s;
  }
  .feed-entry:hover {
    background: rgba(108, 99, 255, 0.06);
    border-left-color: var(--accent);
  }
  .feed-entry.pruned { border-left-color: var(--accent2); }
  .feed-entry.pruned:hover { border-left-color: var(--accent2); }
  .feed-entry.skipped { border-left-color: var(--text-dim); }
  .feed-time { color: var(--text-dim); margin-right: 10px; }
  .feed-model { color: var(--accent); margin-right: 10px; }
  .feed-saved { color: var(--accent2); }
  .feed-cost { color: var(--accent4); }

  .empty-state {
    text-align: center;
    padding: 48px 20px;
    color: var(--text-dim);
    font-size: 13px;
    opacity: 0.7;
  }

  @keyframes slideIn {
    from { opacity: 0; transform: translateX(-8px); }
    to { opacity: 1; transform: translateX(0); }
  }
  @keyframes pulse {
    0%, 100% { box-shadow: 0 0 8px var(--green), 0 0 16px rgba(0, 228, 184, 0.3); }
    50% { box-shadow: 0 0 4px var(--green), 0 0 8px rgba(0, 228, 184, 0.15); }
  }

  @media (max-width: 900px) {
    .hero-grid { grid-template-columns: repeat(2, 1fr); }
    .charts-row { grid-template-columns: 1fr; }
  }
</style>
</head>
<body>
<div class="container">

  <!-- Header -->
  <div class="header glass">
    <h1>SNIPSNIP <span>DASHBOARD</span></h1>
    <div class="status">
      <div class="status-dot" id="statusDot"></div>
      <span id="statusText">Connecting...</span>
    </div>
  </div>

  <!-- Hero Stats -->
  <div class="hero-grid">
    <div class="hero-card glass">
      <div class="label">Tokens Saved</div>
      <div class="value" id="totalTokensSaved">-</div>
      <div class="sub" id="totalTokensDetail">-</div>
    </div>
    <div class="hero-card glass">
      <div class="label">Cost Saved</div>
      <div class="value" id="totalCostSaved">-</div>
      <div class="sub" id="costDetail">-</div>
    </div>
    <div class="hero-card glass">
      <div class="label">Requests</div>
      <div class="value" id="totalRequests">-</div>
      <div class="sub" id="requestsDetail">-</div>
    </div>
    <div class="hero-card glass">
      <div class="label">Avg Reduction</div>
      <div class="value" id="avgReduction">-</div>
      <div class="sub" id="reductionDetail">-</div>
    </div>
  </div>

  <!-- Charts -->
  <div class="charts-row">
    <div class="chart-card glass">
      <h3>Tokens Saved Over Time</h3>
      <div class="chart-wrapper">
        <canvas id="tokensChart"></canvas>
      </div>
    </div>
    <div class="chart-card glass">
      <h3>Savings by Stage</h3>
      <div class="chart-wrapper">
        <canvas id="stageChart"></canvas>
      </div>
    </div>
  </div>

  <!-- Model Breakdown -->
  <div class="table-card glass">
    <h3>Model Breakdown</h3>
    <table id="modelTable">
      <thead>
        <tr>
          <th>Model</th>
          <th class="num">Requests</th>
          <th class="num">Tokens Saved</th>
          <th class="num">Cost Saved</th>
        </tr>
      </thead>
      <tbody id="modelBody">
        <tr><td colspan="4" class="empty-state">No data yet</td></tr>
      </tbody>
    </table>
  </div>

  <!-- Session History -->
  <div class="table-card glass">
    <h3>Session History</h3>
    <table id="sessionTable">
      <thead>
        <tr>
          <th>Session</th>
          <th class="num">Reqs</th>
          <th class="num">Before</th>
          <th class="num">After</th>
          <th class="num">Saved</th>
          <th class="num">Cost</th>
          <th>Last Active</th>
        </tr>
      </thead>
      <tbody id="sessionBody">
        <tr><td colspan="7" class="empty-state">No sessions yet</td></tr>
      </tbody>
    </table>
  </div>

  <!-- Live Event Feed -->
  <div class="feed-card glass">
    <h3>Live Event Feed</h3>
    <div class="feed" id="liveFeed">
      <div class="empty-state">Waiting for events...</div>
    </div>
  </div>

</div>

<script>
// --- Formatting ---
function fmtNum(n) {
  if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(1) + 'K';
  return n.toLocaleString();
}
function fmtCost(n) {
  if (n >= 100) return '$' + n.toFixed(0);
  if (n >= 1) return '$' + n.toFixed(2);
  return '$' + n.toFixed(4);
}
function fmtPct(n) { return n.toFixed(1) + '%'; }
function fmtTime(iso) {
  const d = new Date(iso);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}
function fmtDate(iso) {
  const d = new Date(iso);
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ' ' + fmtTime(iso);
}
function shortModel(m) {
  return m.replace('claude-', '').replace(/-\\d{8}$/, '');
}
function shortSession(s) {
  if (!s || s === 'unknown') return 'unknown';
  return s.length > 12 ? s.substring(0, 12) + '...' : s;
}

// --- State ---
let stats = null;
let tokensChartInstance = null;
let stageChartInstance = null;
const feedEntries = [];

// --- DOM Refs ---
const statusDot = document.getElementById('statusDot');
const statusText = document.getElementById('statusText');

// --- Update UI ---
function updateHero() {
  if (!stats) return;
  const lt = stats.lifetime;

  document.getElementById('totalTokensSaved').textContent = fmtNum(lt.totalTokensSaved);
  document.getElementById('totalTokensDetail').textContent =
    fmtNum(lt.totalTokensBefore) + ' before → ' + fmtNum(lt.totalTokensAfter) + ' after';

  document.getElementById('totalCostSaved').textContent = fmtCost(lt.totalCostSaved);
  document.getElementById('costDetail').textContent =
    lt.totalPruned + ' pruned, ' + lt.totalSkipped + ' skipped';

  document.getElementById('totalRequests').textContent = fmtNum(lt.totalRequests);
  document.getElementById('requestsDetail').textContent =
    lt.firstEventAt ? 'Since ' + fmtDate(lt.firstEventAt) : 'No events yet';

  const avgPct = lt.totalTokensBefore > 0
    ? ((lt.totalTokensSaved / lt.totalTokensBefore) * 100) : 0;
  document.getElementById('avgReduction').textContent = fmtPct(avgPct);
  document.getElementById('reductionDetail').textContent =
    'Avg tokens per request: ' + fmtNum(Math.round(lt.totalTokensBefore / Math.max(lt.totalRequests, 1)));
}

function updateTokensChart() {
  if (!stats || !stats.recentEvents.length) return;

  const labels = stats.recentEvents.map(e => fmtTime(e.timestamp));
  const saved = stats.recentEvents.map(e => e.tokensSaved);
  const before = stats.recentEvents.map(e => e.tokensBefore);

  if (tokensChartInstance) {
    tokensChartInstance.data.labels = labels;
    tokensChartInstance.data.datasets[0].data = before;
    tokensChartInstance.data.datasets[1].data = saved;
    tokensChartInstance.update('none');
    return;
  }

  const ctx = document.getElementById('tokensChart').getContext('2d');
  tokensChartInstance = new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [
        {
          label: 'Before',
          data: before,
          borderColor: '#6c63ff44',
          backgroundColor: '#6c63ff11',
          fill: true,
          tension: 0.3,
          pointRadius: 2,
        },
        {
          label: 'Saved',
          data: saved,
          borderColor: '#00d4aa',
          backgroundColor: '#00d4aa22',
          fill: true,
          tension: 0.3,
          pointRadius: 3,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { intersect: false, mode: 'index' },
      plugins: {
        legend: { labels: { color: '#8888a0', font: { family: 'monospace', size: 11 } } },
      },
      scales: {
        x: {
          ticks: { color: '#8888a0', font: { family: 'monospace', size: 10 }, maxTicksLimit: 8 },
          grid: { color: '#2a2a3a' },
        },
        y: {
          ticks: {
            color: '#8888a0',
            font: { family: 'monospace', size: 10 },
            callback: function(v) { return fmtNum(v); },
          },
          grid: { color: '#2a2a3a' },
        },
      },
    },
  });
}

function updateStageChart() {
  if (!stats || !Object.keys(stats.byStage).length) return;

  const stageNames = Object.keys(stats.byStage);
  const stageValues = stageNames.map(s => stats.byStage[s].totalTokensSaved);
  const colors = ['#6c63ff', '#00d4aa', '#ff6b6b', '#ffd93d', '#ff9f43', '#a29bfe', '#fd79a8', '#00cec9', '#e17055'];

  if (stageChartInstance) {
    stageChartInstance.data.labels = stageNames;
    stageChartInstance.data.datasets[0].data = stageValues;
    stageChartInstance.update('none');
    return;
  }

  const ctx = document.getElementById('stageChart').getContext('2d');
  stageChartInstance = new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels: stageNames,
      datasets: [{
        data: stageValues,
        backgroundColor: colors.slice(0, stageNames.length),
        borderColor: '#0a0a0f',
        borderWidth: 2,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: 'right',
          labels: { color: '#8888a0', font: { family: 'monospace', size: 10 }, padding: 8 },
        },
        tooltip: {
          callbacks: {
            label: function(ctx) { return ctx.label + ': ' + fmtNum(ctx.parsed) + ' tokens'; },
          },
        },
      },
    },
  });
}

function updateModelTable() {
  if (!stats || !Object.keys(stats.byModel).length) return;
  const body = document.getElementById('modelBody');
  const models = Object.entries(stats.byModel).sort((a, b) => b[1].costSaved - a[1].costSaved);
  body.innerHTML = models.map(([model, m]) =>
    '<tr>' +
    '<td>' + shortModel(model) + '</td>' +
    '<td class="num">' + m.requests + '</td>' +
    '<td class="num tokens">' + fmtNum(m.tokensSaved) + '</td>' +
    '<td class="num cost">' + fmtCost(m.costSaved) + '</td>' +
    '</tr>'
  ).join('');
}

function updateSessionTable() {
  if (!stats || !Object.keys(stats.bySession).length) return;
  const body = document.getElementById('sessionBody');
  const sessions = Object.entries(stats.bySession)
    .sort((a, b) => new Date(b[1].lastEventAt).getTime() - new Date(a[1].lastEventAt).getTime())
    .slice(0, 20);
  body.innerHTML = sessions.map(([sid, s]) =>
    '<tr>' +
    '<td title="' + sid + '">' + shortSession(sid) + '</td>' +
    '<td class="num">' + s.requests + '</td>' +
    '<td class="num">' + fmtNum(s.tokensBefore) + '</td>' +
    '<td class="num">' + fmtNum(s.tokensAfter) + '</td>' +
    '<td class="num tokens">' + fmtNum(s.tokensSaved) + '</td>' +
    '<td class="num cost">' + fmtCost(s.costSaved) + '</td>' +
    '<td>' + fmtDate(s.lastEventAt) + '</td>' +
    '</tr>'
  ).join('');
}

function addFeedEntry(entry) {
  const feed = document.getElementById('liveFeed');
  // Remove empty state
  const empty = feed.querySelector('.empty-state');
  if (empty) empty.remove();

  const cls = entry.skipped ? 'skipped' : 'pruned';
  const div = document.createElement('div');
  div.className = 'feed-entry ' + cls;
  div.innerHTML =
    '<span class="feed-time">' + fmtTime(entry.timestamp) + '</span>' +
    '<span class="feed-model">' + shortModel(entry.model) + '</span>' +
    (entry.skipped
      ? '<span style="color:var(--text-dim)">skipped (under budget)</span>'
      : '<span class="feed-saved">' + fmtNum(entry.tokensSaved) + ' tokens</span> ' +
        '<span class="feed-cost">' + fmtCost(entry.estimatedCostSaved) + '</span> ' +
        '<span style="color:var(--text-dim)">' + entry.durationMs + 'ms</span>'
    );

  feed.insertBefore(div, feed.firstChild);

  // Keep only last 50
  while (feed.children.length > 50) {
    feed.removeChild(feed.lastChild);
  }
}

function fullUpdate() {
  updateHero();
  updateTokensChart();
  updateStageChart();
  updateModelTable();
  updateSessionTable();
}

// --- SSE Connection ---
let eventSource = null;
let reconnectTimer = null;

function connectSSE() {
  if (eventSource) {
    eventSource.close();
  }

  eventSource = new EventSource('/api/stats/stream');

  eventSource.addEventListener('init', function(e) {
    stats = JSON.parse(e.data);
    fullUpdate();
    // Populate feed from recent events
    const feed = document.getElementById('liveFeed');
    feed.innerHTML = '';
    stats.recentEvents.slice().reverse().forEach(function(entry) {
      addFeedEntry(entry);
    });
    statusDot.classList.add('connected');
    statusText.textContent = 'Connected';
  });

  eventSource.addEventListener('update', function(e) {
    const entry = JSON.parse(e.data);
    // Re-fetch full stats to keep aggregate in sync
    fetch('/api/stats')
      .then(function(r) { return r.json(); })
      .then(function(data) {
        stats = data;
        fullUpdate();
      });
    addFeedEntry(entry);
  });

  eventSource.onerror = function() {
    statusDot.classList.remove('connected');
    statusText.textContent = 'Disconnected — reconnecting...';
    eventSource.close();
    // Reconnect after 5s
    clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(connectSSE, 5000);
  };
}

// --- Polling Fallback ---
function pollFallback() {
  fetch('/api/stats')
    .then(function(r) { return r.json(); })
    .then(function(data) {
      stats = data;
      fullUpdate();
    })
    .catch(function() {});
}

// Start SSE, with polling fallback every 30s
connectSSE();
setInterval(pollFallback, 30000);
</script>
</body>
</html>`;
}
