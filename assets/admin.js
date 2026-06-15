/*
 * admin.js — fetches leads / feedback (token doGet) + posts overview (static JSON)
 * and renders KPIs, Chart.js charts, and tables. Falls back to data/*-snapshot.json
 * if the live endpoint can't be reached.
 *
 * ⚠️ The READ_TOKEN this uses is NOT secret (see assets/config.js). This dashboard
 * keeps out casual visitors only.
 */
(function () {
  var SCRIPT_URL = (window.CONFIG && window.CONFIG.SCRIPT_URL) || '';
  var TOKEN = (window.CONFIG && window.CONFIG.READ_TOKEN) || '';
  var charts = [];

  function el(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  function setStatus(text, ok) {
    var pill = el('statusPill');
    if (!pill) return;
    pill.textContent = text;
    pill.className = 'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ' +
      (ok ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
          : 'bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300');
  }

  async function fetchType(type) {
    var url = SCRIPT_URL + '?type=' + encodeURIComponent(type) + '&token=' + encodeURIComponent(TOKEN);
    var res = await fetch(url, { cache: 'no-store' });
    var data = await res.json();
    if (!data.ok) throw new Error(data.error || 'fetch_failed');
    return data.rows || [];
  }

  async function fetchSnapshot(type) {
    var res = await fetch('../data/' + type + '-snapshot.json', { cache: 'no-store' });
    if (!res.ok) throw new Error('no snapshot');
    return res.json();
  }

  async function fetchPosts() {
    try {
      var res = await fetch('posts.json', { cache: 'no-store' });
      if (!res.ok) return [];
      return res.json();
    } catch (e) { return []; }
  }

  // --- theme-aware chart palette ---
  function palette() { return ['#F59E0B', '#D97706', '#0EA5E9', '#10B981', '#8B5CF6', '#EF4444', '#64748B']; }
  function gridColor() { return document.documentElement.classList.contains('dark') ? 'rgba(148,163,184,.2)' : 'rgba(15,23,42,.08)'; }
  function tickColor() { return document.documentElement.classList.contains('dark') ? '#94A3B8' : '#475569'; }

  function makeChart(id, cfg) {
    var ctx = el(id);
    if (!ctx) return;
    cfg.options = cfg.options || {};
    cfg.options.responsive = true;
    cfg.options.maintainAspectRatio = false;
    cfg.options.plugins = cfg.options.plugins || {};
    cfg.options.plugins.legend = cfg.options.plugins.legend || { labels: { color: tickColor() } };
    if (cfg.options.scales) {
      ['x', 'y'].forEach(function (ax) {
        if (cfg.options.scales[ax]) {
          cfg.options.scales[ax].grid = { color: gridColor() };
          cfg.options.scales[ax].ticks = Object.assign({ color: tickColor() }, cfg.options.scales[ax].ticks || {});
        }
      });
    }
    charts.push(new Chart(ctx, cfg));
  }

  function destroyCharts() { charts.forEach(function (c) { c.destroy(); }); charts = []; }

  // --- aggregation helpers ---
  function dayKey(iso) { return String(iso || '').slice(0, 10); }
  function countBy(rows, key) {
    var m = {};
    rows.forEach(function (r) { var k = (r[key] || '(none)'); m[k] = (m[k] || 0) + 1; });
    return m;
  }
  function lastNDays(rows, n) {
    var cutoff = Date.now() - n * 86400000;
    return rows.filter(function (r) { var t = Date.parse(r.timestamp); return !isNaN(t) && t >= cutoff; }).length;
  }

  function renderKPIs(leads, feedback) {
    var ratings = feedback.map(function (r) { return Number(r.rating) || 0; }).filter(Boolean);
    var avg = ratings.length ? (ratings.reduce(function (a, b) { return a + b; }, 0) / ratings.length) : 0;
    var kpis = [
      ['Total leads', leads.length],
      ['Leads · last 7d', lastNDays(leads, 7)],
      ['Total feedback', feedback.length],
      ['Avg rating', avg ? avg.toFixed(1) : '—'],
    ];
    el('kpis').innerHTML = kpis.map(function (k) {
      return '<div class="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">' +
        '<dt class="text-sm text-slate-500 dark:text-slate-400">' + esc(k[0]) + '</dt>' +
        '<dd class="brand-text mt-1 font-display text-3xl font-extrabold">' + esc(k[1]) + '</dd></div>';
    }).join('');
  }

  function buildCharts(leads, feedback) {
    destroyCharts();
    var pal = palette();

    // Leads over time (last 14 days)
    var days = [];
    for (var i = 13; i >= 0; i--) days.push(new Date(Date.now() - i * 86400000).toISOString().slice(0, 10));
    var byDay = countBy(leads, 'timestamp_day');
    leads.forEach(function (r) { r.timestamp_day = dayKey(r.timestamp); });
    byDay = countBy(leads, 'timestamp_day');
    makeChart('chartLeadsTime', {
      type: 'bar',
      data: { labels: days, datasets: [{ label: 'Leads', data: days.map(function (d) { return byDay[d] || 0; }), backgroundColor: pal[0], borderRadius: 4 }] },
      options: { plugins: { legend: { display: false } }, scales: { x: {}, y: { beginAtZero: true, ticks: { precision: 0 } } } },
    });

    // Leads by source
    var bySource = countBy(leads, 'source');
    makeChart('chartLeadsSource', {
      type: 'doughnut',
      data: { labels: Object.keys(bySource), datasets: [{ data: Object.values(bySource), backgroundColor: pal }] },
    });

    // Rating distribution 1..5
    var dist = [1, 2, 3, 4, 5].map(function (n) { return feedback.filter(function (r) { return Number(r.rating) === n; }).length; });
    makeChart('chartRatings', {
      type: 'bar',
      data: { labels: ['1', '2', '3', '4', '5'], datasets: [{ label: 'Ratings', data: dist, backgroundColor: pal[1], borderRadius: 4 }] },
      options: { plugins: { legend: { display: false } }, scales: { x: {}, y: { beginAtZero: true, ticks: { precision: 0 } } } },
    });

    // Feedback by category
    var byCat = countBy(feedback, 'category');
    makeChart('chartCategory', {
      type: 'doughnut',
      data: { labels: Object.keys(byCat), datasets: [{ data: Object.values(byCat), backgroundColor: pal }] },
    });
  }

  function renderLeadsTable(rows) {
    var body = rows.map(function (r) {
      return '<tr class="border-t border-slate-100 dark:border-slate-800">' +
        '<td class="px-3 py-2 text-sm text-slate-500 dark:text-slate-400 whitespace-nowrap">' + esc(dayKey(r.timestamp)) + '</td>' +
        '<td class="px-3 py-2 text-sm font-medium dark:text-white">' + esc(r.name) + '</td>' +
        '<td class="px-3 py-2 text-sm"><a class="text-brand-gold hover:underline" href="mailto:' + esc(r.email) + '">' + esc(r.email) + '</a></td>' +
        '<td class="px-3 py-2 text-sm text-slate-600 dark:text-slate-300">' + esc(r.company) + '</td>' +
        '<td class="px-3 py-2 text-sm text-slate-600 dark:text-slate-300">' + esc(r.source) + '</td>' +
        '<td class="px-3 py-2 text-sm text-slate-600 dark:text-slate-300">' + esc(r.message) + '</td></tr>';
    }).join('');
    el('leadsTable').innerHTML = body || emptyRow(6);
  }

  function renderFeedbackTable(rows) {
    var body = rows.map(function (r) {
      var stars = '★★★★★'.slice(0, Number(r.rating) || 0) + '☆☆☆☆☆'.slice(0, 5 - (Number(r.rating) || 0));
      return '<tr class="border-t border-slate-100 dark:border-slate-800">' +
        '<td class="px-3 py-2 text-sm text-slate-500 dark:text-slate-400 whitespace-nowrap">' + esc(dayKey(r.timestamp)) + '</td>' +
        '<td class="px-3 py-2 text-sm text-brand-amber">' + stars + '</td>' +
        '<td class="px-3 py-2 text-sm text-slate-600 dark:text-slate-300">' + esc(r.category) + '</td>' +
        '<td class="px-3 py-2 text-sm text-slate-600 dark:text-slate-300">' + esc(r.comments) + '</td>' +
        '<td class="px-3 py-2 text-sm text-slate-500 dark:text-slate-400">' + esc(r.email) + '</td></tr>';
    }).join('');
    el('feedbackTable').innerHTML = body || emptyRow(5);
  }

  function renderPosts(rows) {
    var body = rows.map(function (p) {
      var badge = p.status === 'published'
        ? '<span class="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">published</span>'
        : '<span class="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400">' + esc(p.status || 'draft') + '</span>';
      var view = p.postUrl ? '<a class="text-brand-gold hover:underline" href="' + esc(p.postUrl) + '">View</a>' : '<span class="text-slate-400">—</span>';
      return '<tr class="border-t border-slate-100 dark:border-slate-800">' +
        '<td class="px-3 py-2 text-sm font-medium dark:text-white">' + esc(p.title) + '</td>' +
        '<td class="px-3 py-2 text-sm text-slate-500 dark:text-slate-400 whitespace-nowrap">' + esc(p.publishedDate) + '</td>' +
        '<td class="px-3 py-2 text-sm">' + badge + '</td>' +
        '<td class="px-3 py-2 text-sm"><a class="text-brand-gold hover:underline" href="' + esc(p.docUrl) + '" target="_blank" rel="noopener">Edit doc</a></td>' +
        '<td class="px-3 py-2 text-sm">' + view + '</td></tr>';
    }).join('');
    el('postsTable').innerHTML = body || emptyRow(5);
  }

  function emptyRow(cols) {
    return '<tr><td colspan="' + cols + '" class="px-3 py-6 text-center text-sm text-slate-400 dark:text-slate-500">No data yet.</td></tr>';
  }

  var lastLeads = [], lastFeedback = [];

  async function load() {
    var leads, feedback, live = true;
    try {
      var both = await Promise.all([fetchType('lead'), fetchType('feedback')]);
      leads = both[0]; feedback = both[1];
    } catch (e) {
      live = false;
      try { var snap = await Promise.all([fetchSnapshot('lead'), fetchSnapshot('feedback')]); leads = snap[0]; feedback = snap[1]; }
      catch (e2) { leads = []; feedback = []; }
    }
    lastLeads = leads; lastFeedback = feedback;
    setStatus(live ? 'Live' : 'Snapshot (offline)', live);

    renderKPIs(leads, feedback);
    buildCharts(leads, feedback);
    renderLeadsTable(leads);
    renderFeedbackTable(feedback);
    renderPosts(await fetchPosts());
  }

  // Re-theme charts when the dark toggle flips.
  var toggle = el('themeToggle');
  if (toggle) toggle.addEventListener('click', function () { setTimeout(function () { buildCharts(lastLeads, lastFeedback); }, 30); });

  load();
})();
