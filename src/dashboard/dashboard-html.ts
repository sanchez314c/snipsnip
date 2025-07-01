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
    --bg: #0a0a0f;
    --surface: #12121a;
    --surface2: #1a1a26;
    --border: #2a2a3a;
    --text: #e0e0e8;
    --text-dim: #8888a0;
    --accent: #6c63ff;
    --accent2: #00d4aa;
    --accent3: #ff6b6b;
    --accent4: #ffd93d;
    --green: #00d4aa;
    --red: #ff6b6b;
  }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    background: var(--bg);
    color: var(--text);
    font-family: 'SF Mono', 'Fira Code', 'JetBrains Mono', monospace;
    font-size: 14px;
    line-height: 1.6;
    min-height: 100vh;
  }
  .container {
    max-width: 1400px;
    margin: 0 auto;
    padding: 20px;
  }

  /* Header */
  .header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 16px 24px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 8px;
    margin-bottom: 20px;
  }
  .header h1 {
    font-size: 20px;
    font-weight: 700;
    color: var(--accent);
    letter-spacing: 2px;
  }
  .header h1 span { color: var(--text-dim); font-weight: 400; }
  .status {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 12px;
    color: var(--text-dim);
  }
  .status-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--red);
    transition: background 0.3s;
  }
  .status-dot.connected { background: var(--green); }

  /* Hero Stats */
  .hero-grid {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 16px;
    margin-bottom: 20px;
  }
  .hero-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 20px;
    text-align: center;
    transition: border-color 0.3s;
  }
  .hero-card:hover { border-color: var(--accent); }
  .hero-card .label {
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 1.5px;
    color: var(--text-dim);
    margin-bottom: 8px;
  }
  .hero-card .value {
    font-size: 32px;
    font-weight: 700;
    color: var(--accent2);
  }
  .hero-card .sub {
    font-size: 11px;
    color: var(--text-dim);
    margin-top: 4px;
  }

  /* Charts Row */
  .charts-row {
    display: grid;
    grid-template-columns: 2fr 1fr;
    gap: 16px;
    margin-bottom: 20px;
  }
  .chart-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 20px;
  }
  .chart-card h3 {
    font-size: 13px;
    text-transform: uppercase;
    letter-spacing: 1px;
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
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 20px;
    margin-bottom: 20px;
    overflow-x: auto;
  }
  .table-card h3 {
    font-size: 13px;
    text-transform: uppercase;
    letter-spacing: 1px;
    color: var(--text-dim);
    margin-bottom: 12px;
  }
  table {
    width: 100%;
    border-collapse: collapse;
  }
  th, td {
    padding: 8px 12px;
    text-align: left;
    border-bottom: 1px solid var(--border);
    font-size: 13px;
  }
  th {
    color: var(--text-dim);
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 1px;
    font-weight: 600;
  }
  td { color: var(--text); }
  tr:hover td { background: var(--surface2); }
  .num { text-align: right; font-variant-numeric: tabular-nums; }
  .cost { color: var(--accent2); }
  .tokens { color: var(--accent); }

  /* Live Feed */
  .feed-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 20px;
    margin-bottom: 20px;
  }
  .feed-card h3 {
    font-size: 13px;
    text-transform: uppercase;
    letter-spacing: 1px;
    color: var(--text-dim);
    margin-bottom: 12px;
  }
  .feed {
    max-height: 300px;
    overflow-y: auto;
    font-size: 12px;
  }
  .feed-entry {
    padding: 8px 12px;
    border-left: 3px solid var(--border);
    margin-bottom: 6px;
    background: var(--surface2);
    border-radius: 0 4px 4px 0;
    animation: fadeIn 0.3s ease;
  }
  .feed-entry.pruned { border-left-color: var(--accent2); }
  .feed-entry.skipped { border-left-color: var(--text-dim); }
  .feed-time { color: var(--text-dim); margin-right: 8px; }
  .feed-model { color: var(--accent); margin-right: 8px; }
  .feed-saved { color: var(--accent2); }
  .feed-cost { color: var(--accent4); }

  .empty-state {
    text-align: center;
    padding: 40px;
    color: var(--text-dim);
    font-style: italic;
  }

  @keyframes fadeIn {
    from { opacity: 0; transform: translateY(-4px); }
    to { opacity: 1; transform: translateY(0); }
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
  <div class="header">
    <h1>SNIPSNIP <span>DASHBOARD</span></h1>
    <div class="status">
      <div class="status-dot" id="statusDot"></div>
      <span id="statusText">Connecting...</span>
    </div>
  </div>

  <!-- Hero Stats -->
  <div class="hero-grid">
    <div class="hero-card">
      <div class="label">Tokens Saved</div>
      <div class="value" id="totalTokensSaved">-</div>
      <div class="sub" id="totalTokensDetail">-</div>
    </div>
    <div class="hero-card">
      <div class="label">Cost Saved</div>
      <div class="value" id="totalCostSaved">-</div>
      <div class="sub" id="costDetail">-</div>
    </div>
    <div class="hero-card">
      <div class="label">Requests</div>
      <div class="value" id="totalRequests">-</div>
      <div class="sub" id="requestsDetail">-</div>
    </div>
    <div class="hero-card">
      <div class="label">Avg Reduction</div>
      <div class="value" id="avgReduction">-</div>
      <div class="sub" id="reductionDetail">-</div>
    </div>
  </div>

  <!-- Charts -->
  <div class="charts-row">
    <div class="chart-card">
      <h3>Tokens Saved Over Time</h3>
      <div class="chart-wrapper">
        <canvas id="tokensChart"></canvas>
      </div>
    </div>
    <div class="chart-card">
      <h3>Savings by Stage</h3>
      <div class="chart-wrapper">
        <canvas id="stageChart"></canvas>
      </div>
    </div>
  </div>

  <!-- Model Breakdown -->
  <div class="table-card">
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
  <div class="table-card">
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
  <div class="feed-card">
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
