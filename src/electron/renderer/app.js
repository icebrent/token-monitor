'use strict';

const api = window.codexOffline;
const analysis = window.codexAnalysis;
const metrics = window.codexUsageMetrics;

const state = { stats: null, settings: null, page: 0, mini: true };
const byId = (id) => document.getElementById(id);
const format = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 });
const exact = new Intl.NumberFormat('en-US');
const setText = (id, value) => { byId(id).textContent = value; };
const dayLabel = (date) => new Date(date + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
function usageTooltip(node, text) {
  node.title = text;
  node.setAttribute('aria-label', text);
  node.addEventListener('pointermove', (event) => {
    node.removeAttribute('title');
    const tooltip = byId('usage-tooltip'); tooltip.textContent = text; tooltip.hidden = false;
    const bounds = tooltip.getBoundingClientRect();
    const target = node.getBoundingClientRect();
    const right = Math.max(event.clientX, target.right ?? event.clientX) + 14;
    const below = Math.max(event.clientY, target.bottom ?? event.clientY) + 18;
    const left = right + bounds.width <= window.innerWidth - 8 ? right : Math.min(event.clientX, target.left ?? event.clientX) - bounds.width - 14;
    const top = below + bounds.height <= window.innerHeight - 8 ? below : Math.min(event.clientY, target.top ?? event.clientY) - bounds.height - 14;
    tooltip.style.left = `${Math.max(8, Math.min(left, window.innerWidth - bounds.width - 8))}px`;
    tooltip.style.top = `${Math.max(8, Math.min(top, window.innerHeight - bounds.height - 8))}px`;
  });
  node.addEventListener('pointerleave', () => { byId('usage-tooltip').hidden = true; });
}
function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}
function detail(container, label, value, title) {
  if (value === null || value === undefined || value === '') return;
  const row = element('div', undefined, 'diagnostic-row');
  const text = element('small', String(value));
  if (title) text.title = title;
  row.append(element('span', label), text);
  container.append(row);
}
function optionalStat(id, value, label = null) {
  byId(id + '-card').hidden = value === null || value === undefined;
  if (value !== null && value !== undefined) setText(id, label || format.format(value));
}
function paceDetails(pace, percent) {
  const delta = pace.difference.toLocaleString('en-US', { maximumFractionDigits: 1, signDisplay: 'exceptZero' });
  const time = pace.timeLeft.toLocaleString('en-US', { maximumFractionDigits: 1 });
  return `Weekly usage pace\nTime remaining: ${time}%\nQuota remaining: ${percent}%\nPace difference: ${delta} pp`
    + (pace.ratio === null ? '' : `\nAverage usage: ${pace.ratio.toFixed(2)}× the steady rate`);
}
function addPaceMarker(target, pace) {
  const marker = element('span', undefined, 'pace-marker');
  marker.setAttribute('aria-hidden', 'true');
  marker.style.setProperty('--pace', pace.timeLeft / 100);
  target.append(marker);
}
function renderLimits() {
  const now = new Date();
  const container = byId('limits'); container.replaceChildren();
  const compact = byId('compact-quota'); compact.replaceChildren();
  const warnings = []; const credits = []; const mini = []; const miniDetails = [];
  if (state.stats?.ordinaryUsageAllowed === false) warnings.push('Ordinary included usage is currently unavailable');
  const windows = (state.stats?.limits || []).flatMap((bucket) => bucket.windows.map((limit) => ({ bucket, limit })));
  windows.sort((a, b) => (a.limit.windowDurationMins ?? Infinity) - (b.limit.windowDurationMins ?? Infinity));
  for (const { bucket, limit } of windows) {
    const duration = limit.windowDurationMins === 300 ? '5-hour' : limit.windowDurationMins === 10080 ? 'Weekly' : limit.windowDurationMins === null ? limit.key : limit.windowDurationMins + ' min';
    const remaining = Math.min(100, Math.max(0, 100 - limit.usedPercent));
    const percent = remaining.toLocaleString('en-US', { maximumFractionDigits: 1 });
    const tone = remaining <= 10 ? 'low' : remaining <= 30 ? 'warning' : 'healthy';
    const stale = Boolean(state.stats.errors?.limits);
    const status = stale ? 'Last known' : tone === 'healthy' ? 'Healthy' : tone === 'warning' ? 'Low' : 'Critical';
    const card = element('article', undefined, 'limit-card quota-' + tone);
    const value = element('strong', percent + '% ', 'ring');
    if (percent.length > 3) value.classList.add('fraction');
    value.style.setProperty('--remaining', remaining + '%');
    value.append(element('span', status, 'quota-unit'));
    const pace = stale ? null : metrics.weeklyPace(limit, now.getTime());
    const details = pace ? paceDetails(pace, percent) : '';
    if (pace) {
      addPaceMarker(value, pace);
      value.title = details;
      value.setAttribute('aria-label', `${status}\n${details}`);
    }
    const heading = element('h2', (duration === '5-hour' ? '5h' : duration) + ' remaining');
    heading.title = heading.textContent;
    card.append(heading, value);
    const reset = metrics.resetTime(limit.resetsAt, now);
    const text = element('p', reset?.text || 'Reset —', 'reset');
    text.title = reset?.title || 'Reset time unavailable';
    card.append(text);
    if (state.stats.limits.length > 1) {
      const name = element('small', bucket.name);
      name.title = bucket.name;
      card.append(name);
    }
    container.append(card);
    if ([300, 10080].includes(limit.windowDurationMins) && (state.stats.limits.length === 1 || bucket.id === 'codex')) {
      const label = limit.windowDurationMins === 300 ? '5h' : 'Weekly';
      const caption = stale ? 'Last known' : reset?.text || 'Reset —';
      const group = element('span', undefined, `compact-quota-group quota-${tone}`);
      const heading = element('span', undefined, 'compact-quota-heading');
      heading.append(element('span', `${label} `, 'compact-quota-label'), element('strong', `${percent}%`, 'compact-quota-value'), element('small', caption, 'compact-reset'));
      const miniTrack = element('span', undefined, 'compact-quota-track');
      miniTrack.setAttribute('aria-hidden', 'true');
      const miniFill = element('span', undefined, 'compact-quota-fill'); miniFill.style.width = `${remaining}%`; miniTrack.append(miniFill);
      if (pace) addPaceMarker(miniTrack, pace);
      group.append(heading, miniTrack);
      if (mini.length) { const separator = element('span', ' ', 'compact-quota-separator'); separator.setAttribute('aria-hidden', 'true'); compact.append(separator); }
      compact.append(group); mini.push(group);
      miniDetails.push((details ? `${details}\n${status}` : `${duration}\n${percent}% remaining · ${status}`)
        + (reset ? `\n${reset.text}\n${reset.title}` : ''));
    }
  }
  for (const bucket of state.stats?.limits || []) {
    if (bucket.rateLimitReachedType) warnings.push(bucket.name + ': ' + bucket.rateLimitReachedType.replaceAll('_', ' '));
    if (bucket.spendControlReached === true) warnings.push(bucket.name + ': spending limit reached');
    if (bucket.credits?.unlimited === true) credits.push('Unlimited credits');
    else if (bucket.credits?.balance && Number(bucket.credits.balance) !== 0) credits.push(`Credits: ${bucket.credits.balance}`);
    const individual = bucket.individualLimit;
    if (individual) {
      for (const key of ['limit', 'used']) if (individual[key] !== null && individual[key] !== undefined) credits.push(`Individual ${key}: ${individual[key]}`);
      if (individual.remainingPercent !== null && individual.remainingPercent !== undefined) credits.push(`Individual remaining: ${individual.remainingPercent}%`);
      const reset = metrics.resetTime(individual.resetsAt); if (reset) credits.push(reset.text);
    }
  }
  const count = state.stats?.rateLimitResetCredits?.availableCount; if (count > 0) credits.unshift(`${count} reset credits available`);
  setText('credit-info', credits.join(' · ')); byId('credit-info').hidden = !credits.length;
  const empty = state.stats?.status === 'loading' ? 'Loading limits…' : 'Limits unavailable';
  setText('limits-unavailable', empty);
  if (!mini.length) compact.append(element('span', empty, 'compact-quota-empty'));
  const compactDetails = (miniDetails.join('\n\n') || 'Official limits unavailable') + '\nClick to expand';
  byId('expand').title = compactDetails; byId('expand').setAttribute('aria-label', compactDetails);
  byId('limit-warning').hidden = !warnings.length; setText('limit-warning', warnings.join(' · ')); byId('limits-unavailable').hidden = container.children.length > 0;
}
function trendPoints() { return metrics.activity(state.stats?.history?.daily || []).trend; }
function renderTrendChart() {
  const chart = byId('daily-trend-chart');
  chart.replaceChildren();
  const points = trendPoints();
  byId('trend-panel').hidden = !points.length;
  const today = Date.parse(metrics.localDate());
  const start = today - 27 * 86400000;
  setText('trend-start', dayLabel(new Date(start).toISOString().slice(0, 10)));
  const model = analysis.sparklinePreview(points, { width: 300, height: 28, gap: 0.25 });
  for (let index = 0; index < points.length; index++) {
    const point = points[index];
    const bar = element('div', undefined, 'trend-bar');
    bar.style.gridColumn = String(1 + (Date.parse(point.date) - start) / 86400000);
    bar.classList.toggle('zero', point.tokens === 0);
    bar.style.setProperty('--height', Math.sqrt(model.bars[index].height / model.height) * 100 + '%');
    usageTooltip(bar, `${dayLabel(point.date)}\n${exact.format(point.tokens)} tokens`);
    chart.append(bar);
  }
}
function renderHeatmap() {
  const daily = state.stats?.history?.daily || [];
  byId('heatmap-panel').hidden = !daily.length;
  const available = Math.max(1, (byId('heatmap-panel').clientWidth || 394) - 26);
  const today = new Date();
  const first = daily[0]?.date || metrics.localDate(today);
  const months = (today.getFullYear() - Number(first.slice(0, 4))) * 12 + today.getMonth() + 1 - Number(first.slice(5, 7));
  const oldest = Math.max(0, Math.floor(months / 6));
  state.page = Math.min(state.page, oldest);
  const end = new Date(today.getFullYear(), today.getMonth() + 1 - state.page * 6, 0);
  const endDate = metrics.localDate(state.page ? end : today);
  const base = analysis.rollingSixMonthHeatmap(daily, { endDate });
  const start = base.cells[0].date;
  byId('earlier').disabled = state.page >= oldest;
  byId('later').disabled = !state.page;
  const shortMonth = (key) => new Date(key + 'T12:00:00').toLocaleDateString('en-US', { month: 'short' });
  setText('range', shortMonth(start) + '–' + shortMonth(endDate) + ' ' + endDate.slice(0, 4));
  byId('range').title = start + ' – ' + endDate + ' · Daily tokens';
  optionalStat('active-days', daily.length ? base.cells.filter((day) => day.tokens > 0).length : null);
  byId('active-days-card').title = start + ' – ' + endDate + ' · Days with tokens';
  const gap = available < 340 ? 2 : 3;
  const cell = Math.max(2, Math.min(10, (available - (base.weeks - 1) * gap) / base.weeks));
  const model = analysis.rollingSixMonthHeatmap(daily, { cell, gap, endDate });
  const chart = byId('heatmap-chart');
  chart.replaceChildren();
  const suppliedDates = new Set(daily.map((day) => day.date));
  chart.style.width = `${model.width}px`;
  chart.style.height = `${model.height + 18}px`;
  for (const cell of model.cells) {
    const node = element('i', undefined, `heatmap-cell level-${cell.intensity}${suppliedDates.has(cell.date) ? '' : ' missing'}`);
    Object.assign(node.style, { left: `${cell.x}px`, top: `${cell.y}px`, width: `${cell.size}px`, height: `${cell.size}px` });
    usageTooltip(node, `${dayLabel(cell.date)}\n` + (suppliedDates.has(cell.date) ? cell.tokens ? exact.format(cell.tokens) + ' tokens' : 'No usage' : 'Not provided by official API'));
    chart.append(node);
  }
  for (const month of model.monthLabels) {
    const label = element('span', new Date(month.label + '-01T12:00:00').toLocaleDateString('en-US', { month: 'short' }), 'heatmap-month');
    label.style.left = `${Math.min(model.width - 22, month.column * (model.cell + model.gap))}px`;
    label.style.top = `${model.height + 3}px`;
    chart.append(label);
  }
}
function toggleNotice(open) {
  byId('notice-details').hidden = !open;
  byId('notice').setAttribute('aria-expanded', String(open));
}
function renderNotice() {
  const notice = byId('notice');
  const error = !byId('error').hidden;
  const warning = !byId('limit-warning').hidden;
  const resets = state.stats?.rateLimitResetCredits?.availableCount;
  const parts = [];
  if (error) parts.push('Refresh failed');
  if (warning) parts.push('Limit reached');
  if (resets > 0) parts.push(exact.format(resets) + (resets === 1 ? ' reset available' : ' resets available'));
  else if (!byId('credit-info').hidden) parts.push('Credits');
  notice.hidden = !parts.length;
  notice.textContent = parts.join(' · ');
  notice.classList.toggle('alert', error || warning);
  notice.title = ['error', 'limit-warning', 'credit-info'].map(byId).filter((node) => !node.hidden).map((node) => node.textContent).join('\n');
  if (notice.hidden) toggleNotice(false);
}
function renderStatus() {
  const stats = state.stats || {};
  const container = byId('status-details'); container.replaceChildren();
  detail(container, 'Plan', metrics.planLabel(stats.planType));
  detail(container, 'Codex CLI', stats.cliStatus || 'Waiting');
  detail(container, 'Official data source', stats.status || 'loading');
  detail(container, 'Last successful refresh', stats.collectedAt ? new Date(stats.collectedAt).toLocaleString('en-US') : 'No successful request yet');
  setText('diagnostics-toggle', `Status: ${stats.cliStatus === 'connected' && !stats.error ? 'Connected' : stats.status === 'loading' ? 'Waiting' : 'Needs attention'}`);
  for (const [key, method] of [['usage', 'account/usage/read'], ['limits', 'account/rateLimits/read']]) {
    const timestamp = stats[key + 'UpdatedAt'];
    detail(container, method, stats.errors?.[key] ? `${stats.errors[key].code}: ${stats.errors[key].message}` : timestamp ? 'Ready' : 'Waiting', timestamp ? 'Last successful client request: ' + new Date(timestamp).toLocaleString('en-US') : null);
  }
}
function render() {
  byId('usage-tooltip').hidden = true;
  const stats = state.stats || {};
  const daily = stats.history?.daily || [];
  const derived = metrics.activity(daily);
  const summary = stats.history?.summary || {};
  const plan = metrics.planLabel(stats.planType);
  byId('plan-badge').hidden = !plan;
  setText('plan-badge', plan || '');
  byId('plan-badge').title = plan || '';
  const failure = Boolean(stats.error) || stats.cliStatus === 'disconnected' && stats.status !== 'loading';
  document.documentElement.dataset.connection = failure ? 'attention' : stats.status === 'loading' ? 'loading' : 'ready';
  byId('error').hidden = !failure;
  const issues = Object.entries(stats.errors || {}).map(([key, issue]) => {
    const reason = { not_logged_in: 'Sign in with Codex CLI', cli_missing: 'Install Codex CLI', unsupported_rpc: 'Update Codex CLI' }[issue.code] || 'Refresh failed';
    const when = stats[key + 'UpdatedAt'];
    return (key === 'usage' ? 'Activity' : 'Limits') + ' · ' + reason + (when ? ' · Last known ' + new Date(when).toLocaleString('en-US') : '');
  });
  setText('error', failure ? issues.join(' / ') || 'Official data unavailable · Try Refresh' : '');
  byId('updated').hidden = failure;
  byId('error').title = stats.error || 'CLI disconnected';
  setText('source-status', failure ? 'Official · Needs attention' : 'Official');
  setText('updated', stats.collectedAt ? '· Updated ' + new Date(stats.collectedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '· Waiting for official usage');
  byId('updated').title = `Client fetch times · Activity: ${stats.usageUpdatedAt || 'unavailable'} · Limits: ${stats.limitsUpdatedAt || 'unavailable'}`;
  optionalStat('total', stats.periods?.allTime?.totalTokens);
  byId('total').title = Number.isSafeInteger(stats.periods?.allTime?.totalTokens) ? exact.format(stats.periods.allTime.totalTokens) + ' tokens' : '';
  optionalStat('month', derived.month?.tokens);
  byId('primary-stats').hidden = byId('month-card').hidden && byId('total-card').hidden;
  byId('month-card').title = 'Calculated from official daily activity' + (derived.month?.partial ? ' · partial' : '');
  optionalStat('peak-day', summary.peakDayTokens);
  optionalStat('current-streak', summary.currentStreak, summary.currentStreak === null || summary.currentStreak === undefined ? null : `${summary.currentStreak} days`);
  optionalStat('longest-streak', summary.longestStreak, summary.longestStreak === null || summary.longestStreak === undefined ? null : `${summary.longestStreak} days`);
  optionalStat('longest-turn', summary.longestRunningTurnSec, metrics.duration(summary.longestRunningTurnSec));
  setText('month-label', derived.month?.partial ? 'Month to date · partial' : 'Month to date');
  byId('activity-empty').hidden = daily.length > 0;
  setText('activity-empty', stats.status === 'loading' ? 'Loading activity…' : 'Daily activity unavailable');
  renderLimits(); renderNotice(); renderTrendChart(); renderHeatmap(); renderStatus();
}
function applyStats(stats) { state.stats = stats; render(); }
function applyTheme(theme = 'system') {
  document.documentElement.dataset.theme = theme;
  document.documentElement.dataset.appearance = theme === 'system' ? (window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : theme;
  byId('system').checked = theme === 'system';
  byId('theme-toggle').title = document.documentElement.dataset.appearance === 'light' ? 'Switch to dark theme' : 'Switch to light theme'; byId('theme-toggle').setAttribute('aria-label', byId('theme-toggle').title);
}
function applySettings(settings) {
  state.settings = settings; applyTheme(settings.theme);
  byId('pin').checked = settings.alwaysOnTop;
  byId('opacity').checked = settings.opacity === 0.9;
}
async function updateSettings(patch) { applySettings(await api.settings.update(patch)); }
function setSettingsOpen(open) {
  if (open) toggleNotice(false);
  byId('settings-popover').hidden = !open; byId('settings-trigger').setAttribute('aria-expanded', String(open));
  if (state.mini) api.window.preferences(open);
  if (open) byId('pin').focus(); else byId('settings-trigger').focus();
}
async function refreshOfficial() {
  byId('refresh').disabled = true;
  try { applyStats(await api.stats.refresh()); }
  catch (error) { byId('error').hidden = false; setText('error', 'Official data temporarily unavailable: ' + error.message); renderNotice(); }
  finally { byId('refresh').disabled = false; }
}
byId('notice').addEventListener('click', () => toggleNotice(byId('notice-details').hidden));
byId('earlier').addEventListener('click', () => { state.page++; renderHeatmap(); });
byId('later').addEventListener('click', () => { state.page = Math.max(0, state.page - 1); renderHeatmap(); });
document.addEventListener('pointerdown', (event) => {
  if (!byId('notice-details').contains(event.target) && !byId('notice').contains(event.target)) toggleNotice(false);
});
byId('refresh').addEventListener('click', refreshOfficial);
function oppositeTheme() { return document.documentElement.dataset.appearance === 'light' ? 'dark' : 'light'; }
byId('theme-toggle').addEventListener('click', () => updateSettings({ theme: oppositeTheme() }));
byId('system').addEventListener('change', (event) => updateSettings({ theme: event.target.checked ? 'system' : document.documentElement.dataset.appearance }));
byId('pin').addEventListener('change', (event) => updateSettings({ alwaysOnTop: event.target.checked }));
byId('opacity').addEventListener('change', (event) => updateSettings({ opacity: event.target.checked ? 0.9 : 1 }));
byId('settings-trigger').addEventListener('click', () => setSettingsOpen(byId('settings-popover').hidden));
byId('settings-close').addEventListener('click', () => setSettingsOpen(false));
byId('diagnostics-toggle').addEventListener('click', () => { const details = byId('status-details'); details.hidden = !details.hidden; byId('diagnostics-toggle').setAttribute('aria-expanded', String(!details.hidden)); });
document.addEventListener('keydown', (event) => {
  if (event.key === 'Tab' && !byId('settings-popover').hidden) {
    const first = byId('settings-close');
    const last = byId('diagnostics-toggle');
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }
  if (event.key !== 'Escape') return;
  if (!byId('notice-details').hidden) { toggleNotice(false); return; }
  if (!byId('settings-popover').hidden) setSettingsOpen(false);
  else if (state.mini) switchMode(false);
});
document.addEventListener('pointerdown', (event) => { if (!byId('settings-popover').hidden && !byId('settings-popover').contains(event.target) && !byId('settings-trigger').contains(event.target)) setSettingsOpen(false); });
byId('minimize').addEventListener('click', () => api.window.minimize()); byId('quit').addEventListener('click', () => api.window.quit());
async function switchMode(mini) {
  toggleNotice(false);
  if (!byId('settings-popover').hidden) setSettingsOpen(false);
  await (mini ? api.window.collapse() : api.window.expand());
  state.mini = mini;
  document.documentElement.classList.toggle('mini', mini);
  byId('compact').hidden = !mini;
  if (!mini) renderHeatmap();
}
byId('collapse').addEventListener('click', () => switchMode(true));
for (const id of ['restore', 'expand']) byId(id).addEventListener('click', () => switchMode(false));
api.stats.onChanged(applyStats);
Promise.all([api.stats.get(), api.settings.get()]).then(([stats, settings]) => { applySettings(settings); applyStats(stats); });
window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => applyTheme(state.settings?.theme)); window.addEventListener('resize', renderHeatmap);
// Relative labels and calendar aggregates update without an RPC request.
setInterval(render, 60000);
