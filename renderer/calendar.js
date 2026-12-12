/* ─────────────────────────────────────────────────────────────
   CALENDAR.JS — Monthly Calendar, Future Plans & Goals Planner
   ───────────────────────────────────────────────────────────── */

'use strict';

const CalendarModule = (() => {
  const MONTH_NAMES = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const PRIORITY_WEIGHT = { high: 0, medium: 1, low: 2 };
  const MAX_RANGE_DAYS = 366;

  const PLAN_KINDS = {
    plan:      { label: 'Plan',      icon: '📋', chipClass: 'kind-plan' },
    goal:      { label: 'Goal',      icon: '🎯', chipClass: 'kind-goal' },
    milestone: { label: 'Milestone', icon: '🏁', chipClass: 'kind-milestone' },
    reminder:  { label: 'Reminder',  icon: '🔔', chipClass: 'kind-reminder' },
  };

  let viewYear = new Date().getFullYear();
  let viewMonth = new Date().getMonth();
  let selectedDate = AppUtils.getLocalDateString();
  let selectedDates = [selectedDate];
  let isMultiSelectMode = false;
  let showFormDetails = false;
  let kindFilter = 'all';
  let showCompleted = true;
  let searchQuery = '';
  let editingPlanId = null;
  let draggingPlanId = null;
  let draggingSourceDate = null;

  function getPlans() {
    if (!Array.isArray(App.state.calendarPlans)) {
      App.state.calendarPlans = [];
    }
    return App.state.calendarPlans;
  }

  function savePlans() {
    App.persistCalendarPlans();
    updateCalendarBadge();
  }

  function parseDateParts(dateStr) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || ''))) return null;
    const [y, m, d] = String(dateStr).split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
    return { year: y, month: m - 1, day: d };
  }

  function diffDays(targetStr, baseStr) {
    const a = parseDateParts(targetStr);
    const b = parseDateParts(baseStr);
    if (!a || !b) return 0;
    const msA = new Date(a.year, a.month, a.day).getTime();
    const msB = new Date(b.year, b.month, b.day).getTime();
    return Math.round((msA - msB) / 86400000);
  }

  function shiftDateStr(dateStr, deltaDays) {
    const parts = parseDateParts(dateStr);
    if (!parts) return dateStr;
    const shifted = new Date(parts.year, parts.month, parts.day + deltaDays);
    return AppUtils.getLocalDateString(shifted);
  }

  function expandDateRange(startStr, endStr) {
    const startParts = parseDateParts(startStr);
    const endParts = parseDateParts(endStr);
    if (!startParts) return [];
    if (!endParts) return [startStr];

    let from = startStr;
    let to = endStr;
    if (to < from) {
      from = endStr;
      to = startStr;
    }

    const fromParts = parseDateParts(from);
    const total = Math.min(MAX_RANGE_DAYS, diffDays(to, from) + 1);
    const result = [];
    for (let i = 0; i < total; i++) {
      const dt = new Date(fromParts.year, fromParts.month, fromParts.day + i);
      result.push(AppUtils.getLocalDateString(dt));
    }
    return result;
  }

  function normalizeDateList(dates) {
    const valid = Array.from(new Set((dates || []).filter(d => Boolean(parseDateParts(d)))));
    return valid.sort();
  }

  function getPlanDates(plan) {
    if (!plan) return [];
    if (Array.isArray(plan.dates) && plan.dates.length > 0) {
      const normalized = normalizeDateList(plan.dates);
      if (normalized.length > 0) return normalized;
    }
    if (parseDateParts(plan.date) && parseDateParts(plan.endDate) && plan.endDate >= plan.date) {
      return expandDateRange(plan.date, plan.endDate);
    }
    if (parseDateParts(plan.date)) {
      return [plan.date];
    }
    return [];
  }

  function isContiguousDates(dates) {
    if (!Array.isArray(dates) || dates.length <= 1) return true;
    for (let i = 1; i < dates.length; i++) {
      if (diffDays(dates[i], dates[i - 1]) !== 1) return false;
    }
    return true;
  }

  function formatRelativeDay(dateStr) {
    const todayStr = AppUtils.getLocalDateString();
    if (dateStr === todayStr) return 'Today';
    const d = diffDays(dateStr, todayStr);
    if (d === 1) return 'Tomorrow';
    if (d === -1) return 'Yesterday';
    if (d > 1) return `In ${d} days`;
    return `${Math.abs(d)} days ago`;
  }

  function formatFullDate(dateStr) {
    const parts = parseDateParts(dateStr);
    if (!parts) return dateStr;
    const d = new Date(parts.year, parts.month, parts.day);
    return d.toLocaleDateString(undefined, {
      weekday: 'long',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  }

  function formatShortDate(dateStr) {
    const parts = parseDateParts(dateStr);
    if (!parts) return dateStr;
    const d = new Date(parts.year, parts.month, parts.day);
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }

  function formatPlanSpanLabel(dates) {
    if (!dates || dates.length <= 1) return '';
    if (isContiguousDates(dates)) {
      return `${formatShortDate(dates[0])} – ${formatShortDate(dates[dates.length - 1])} (${dates.length}d)`;
    }
    const preview = dates.slice(0, 3).map(formatShortDate).join(', ');
    return dates.length > 3 ? `${dates.length} days: ${preview} +${dates.length - 3}` : `${dates.length} days: ${preview}`;
  }

  function sortPlans(items) {
    return [...items].sort((a, b) => {
      if (Boolean(a.completed) !== Boolean(b.completed)) {
        return a.completed ? 1 : -1;
      }
      if ((a.time || '') !== (b.time || '')) {
        if (!a.time) return 1;
        if (!b.time) return -1;
        return a.time.localeCompare(b.time);
      }
      const pa = PRIORITY_WEIGHT[a.priority || 'medium'] ?? 1;
      const pb = PRIORITY_WEIGHT[b.priority || 'medium'] ?? 1;
      if (pa !== pb) return pa - pb;
      return (a.createdAt || 0) - (b.createdAt || 0);
    });
  }

  function matchesFilters(plan) {
    if (kindFilter !== 'all' && (plan.kind || 'plan') !== kindFilter) return false;
    if (!showCompleted && plan.completed) return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      const hay = `${plan.title || ''} ${plan.notes || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  }

  function updateCalendarBadge() {
    const badge = document.getElementById('calendar-today-badge');
    if (!badge) return;
    const todayStr = AppUtils.getLocalDateString();
    const pendingToday = getPlans().filter(p => !p.completed && getPlanDates(p).includes(todayStr)).length;
    if (pendingToday > 0) {
      badge.textContent = String(pendingToday);
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }
  }

  function openCalendarView(targetDate = null) {
    if (targetDate) {
      selectDate(targetDate, false);
    }
    App.state.activePage = null;
    if (window.SidebarModule) window.SidebarModule.setActive(null);
    App.showView('calendar-view');
    render();
  }

  function syncViewMonthToDate(dateStr) {
    const parts = parseDateParts(dateStr);
    if (parts) {
      viewYear = parts.year;
      viewMonth = parts.month;
    }
  }

  function selectDate(dateStr, shouldRender = true) {
    if (!parseDateParts(dateStr)) return;
    selectedDate = dateStr;
    selectedDates = [dateStr];
    syncViewMonthToDate(dateStr);
    if (editingPlanId) {
      const editing = getPlans().find(p => p.id === editingPlanId);
      if (!editing || !getPlanDates(editing).includes(dateStr)) {
        editingPlanId = null;
      }
    }
    if (shouldRender) render();
  }

  function toggleDateSelection(dateStr, shouldRender = true) {
    if (!parseDateParts(dateStr)) return;
    const next = new Set(normalizeDateList(selectedDates));
    if (next.has(dateStr)) {
      if (next.size > 1) {
        next.delete(dateStr);
        if (selectedDate === dateStr) {
          selectedDate = Array.from(next).sort()[0];
        }
      }
    } else {
      next.add(dateStr);
      selectedDate = dateStr;
    }
    selectedDates = Array.from(next).sort();
    syncViewMonthToDate(dateStr);
    if (shouldRender) render();
  }

  function selectDateRange(startStr, endStr, shouldRender = true) {
    const range = expandDateRange(startStr, endStr);
    if (range.length === 0) return;
    selectedDates = range;
    selectedDate = range[0];
    syncViewMonthToDate(endStr || range[0]);
    if (shouldRender) render();
  }

  function setMultiSelectMode(enabled, shouldRender = true) {
    isMultiSelectMode = Boolean(enabled);
    if (shouldRender) render();
  }

  function getSelectedDates() {
    return [...selectedDates];
  }

  function shiftMonth(delta) {
    const d = new Date(viewYear, viewMonth + delta, 1);
    viewYear = d.getFullYear();
    viewMonth = d.getMonth();
    render();
  }

  function goToToday() {
    const today = AppUtils.getLocalDateString();
    selectDate(today, true);
  }

  function resolvePlanDatesFromPayload(payload) {
    if (Array.isArray(payload.dates) && payload.dates.length > 0) {
      const normalized = normalizeDateList(payload.dates);
      if (normalized.length > 0) return normalized;
    }
    const start = payload.date || selectedDate;
    const end = payload.endDate;
    if (parseDateParts(start) && parseDateParts(end) && end >= start) {
      return expandDateRange(start, end);
    }
    if (parseDateParts(start)) return [start];
    return [selectedDate];
  }

  function addOrUpdatePlan(payload) {
    const plans = getPlans();
    const now = Date.now();
    const title = String(payload.title || '').trim();
    if (!title) return null;

    const dates = resolvePlanDatesFromPayload(payload);
    const primaryDate = dates[0];
    const endDate = dates[dates.length - 1];

    if (editingPlanId) {
      const item = plans.find(p => p.id === editingPlanId);
      if (item) {
        item.title = title;
        item.date = primaryDate;
        item.endDate = endDate;
        item.dates = dates;
        item.kind = payload.kind || 'plan';
        item.priority = payload.priority || 'medium';
        item.time = payload.time || '';
        item.notes = String(payload.notes || '').trim();
        item.linkedPageId = payload.linkedPageId || null;
        item.updatedAt = now;
        selectedDate = dates.includes(selectedDate) ? selectedDate : primaryDate;
        selectedDates = [selectedDate];
        isMultiSelectMode = false;
        showFormDetails = false;
        syncViewMonthToDate(selectedDate);
        editingPlanId = null;
        savePlans();
        render();
        AppUtils.showToast('Plan updated');
        return item;
      }
      editingPlanId = null;
    }

    const plan = {
      id: AppUtils.generateId('plan_'),
      date: primaryDate,
      endDate,
      dates,
      title,
      notes: String(payload.notes || '').trim(),
      kind: payload.kind || 'plan',
      priority: payload.priority || 'medium',
      time: payload.time || '',
      completed: false,
      linkedPageId: payload.linkedPageId || null,
      createdAt: now,
      updatedAt: now,
      completedAt: null,
    };

    plans.push(plan);
    selectedDate = dates.includes(selectedDate) ? selectedDate : primaryDate;
    selectedDates = [selectedDate];
    isMultiSelectMode = false;
    showFormDetails = false;
    syncViewMonthToDate(selectedDate);
    savePlans();
    render();
    const spanText = dates.length > 1 ? `${dates.length} days` : formatShortDate(primaryDate);
    AppUtils.showToast(`${(PLAN_KINDS[plan.kind] || PLAN_KINDS.plan).label} scheduled for ${spanText}`);
    return plan;
  }

  function togglePlanCompleted(planId) {
    const plan = getPlans().find(p => p.id === planId);
    if (!plan) return;
    plan.completed = !plan.completed;
    plan.completedAt = plan.completed ? Date.now() : null;
    plan.updatedAt = Date.now();
    savePlans();
    render();
  }

  function deletePlan(planId) {
    const plans = getPlans();
    const idx = plans.findIndex(p => p.id === planId);
    if (idx === -1) return;
    plans.splice(idx, 1);
    if (editingPlanId === planId) editingPlanId = null;
    savePlans();
    render();
    AppUtils.showToast('Plan removed');
  }

  function movePlanToDate(planId, targetDate, sourceDate = null) {
    const plan = getPlans().find(p => p.id === planId);
    if (!plan || !parseDateParts(targetDate)) return;
    const dates = getPlanDates(plan);
    if (dates.length === 0) return;

    const anchor = sourceDate && dates.includes(sourceDate) ? sourceDate : dates[0];
    const delta = diffDays(targetDate, anchor);
    if (delta === 0) return;

    const shiftedDates = normalizeDateList(dates.map(d => shiftDateStr(d, delta)));
    plan.dates = shiftedDates;
    plan.date = shiftedDates[0];
    plan.endDate = shiftedDates[shiftedDates.length - 1];
    plan.updatedAt = Date.now();
    selectedDate = targetDate;
    selectedDates = [targetDate];
    savePlans();
    render();
    AppUtils.showToast(`Moved to ${formatShortDate(targetDate)}`);
  }

  function openOrCreateDailyNoteForDate(dateStr) {
    let page = App.state.pages.find(p => p.title === dateStr);
    if (!page) {
      page = App.createPage('📅', dateStr);
      if (window.SidebarModule) window.SidebarModule.render();
    }
    App.navigateToPage(page.id);
  }

  function createLinkedNoteForPlan(planId) {
    const plan = getPlans().find(p => p.id === planId);
    if (!plan) return;
    const kindMeta = PLAN_KINDS[plan.kind] || PLAN_KINDS.plan;
    const dates = getPlanDates(plan);
    const scheduleStr = dates.length > 1 ? formatPlanSpanLabel(dates) : (plan.date || selectedDate);
    const page = App.createPage(kindMeta.icon, plan.title);
    const deltaOps = [
      { insert: `${plan.title}\n`, attributes: { header: 1 } },
      { insert: `Scheduled: ${scheduleStr}${plan.time ? ` at ${plan.time}` : ''} • ${kindMeta.label}\n\n` },
    ];
    if (plan.notes) {
      deltaOps.push({ insert: 'Plan & Goals\n', attributes: { header: 2 } });
      deltaOps.push({ insert: `${plan.notes}\n\n` });
    }
    deltaOps.push({ insert: 'Action Steps\n', attributes: { header: 2 } });
    deltaOps.push({ insert: '\n', attributes: { list: 'check' } });

    App.updatePage(page.id, { content: JSON.stringify({ ops: deltaOps }) });
    plan.linkedPageId = page.id;
    plan.updatedAt = Date.now();
    savePlans();
    if (window.SidebarModule) window.SidebarModule.render();
    App.navigateToPage(page.id);
  }

  function buildMonthCells() {
    const firstOfMonth = new Date(viewYear, viewMonth, 1);
    const startOffset = firstOfMonth.getDay();
    const gridStart = new Date(viewYear, viewMonth, 1 - startOffset);
    const cells = [];

    for (let i = 0; i < 42; i++) {
      const cellDate = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
      cells.push({
        dateStr: AppUtils.getLocalDateString(cellDate),
        dayNum: cellDate.getDate(),
        inCurrentMonth: cellDate.getMonth() === viewMonth && cellDate.getFullYear() === viewYear,
      });
    }
    return cells;
  }

  function getChipSpanClass(dates, cellDate) {
    if (dates.length <= 1) return '';
    if (!isContiguousDates(dates)) return 'multi-day multi-picked';
    const idx = dates.indexOf(cellDate);
    if (idx === 0) return 'multi-day multi-start';
    if (idx === dates.length - 1) return 'multi-day multi-end';
    return 'multi-day multi-mid';
  }

  function render() {
    const container = document.getElementById('calendar-view');
    if (!container) return;

    const plans = getPlans();
    const todayStr = AppUtils.getLocalDateString();
    const filtered = plans.filter(matchesFilters);

    const byDate = new Map();
    filtered.forEach((p) => {
      getPlanDates(p).forEach((d) => {
        if (!byDate.has(d)) byDate.set(d, []);
        byDate.get(d).push(p);
      });
    });
    byDate.forEach((items, key) => byDate.set(key, sortPlans(items)));

    const dailyNoteDates = new Set(
      (App.state.pages || []).map(p => p.title).filter(t => /^\d{4}-\d{2}-\d{2}$/.test(t || ''))
    );

    const upcomingPending = plans
      .filter(p => !p.completed)
      .map(p => {
        const dates = getPlanDates(p);
        const nextDate = dates.find(d => d >= todayStr) || null;
        return nextDate ? { plan: p, dates, nextDate } : null;
      })
      .filter(Boolean)
      .sort((a, b) => a.nextDate.localeCompare(b.nextDate) || (a.plan.time || '').localeCompare(b.plan.time || ''));

    const totalGoalsPending = plans.filter(p => !p.completed && p.kind === 'goal').length;
    const totalPending = plans.filter(p => !p.completed).length;
    const totalDone = plans.filter(p => p.completed).length;

    const editingItem = editingPlanId ? plans.find(p => p.id === editingPlanId) : null;
    const dayItems = byDate.get(selectedDate) || [];
    const cells = buildMonthCells();

    const activeSelectedDates = normalizeDateList(selectedDates.length > 0 ? selectedDates : [selectedDate]);
    const selectedSet = new Set(activeSelectedDates);
    const contiguousSelected = isContiguousDates(activeSelectedDates);

    const yearOptions = [];
    const baseYear = new Date().getFullYear();
    for (let y = baseYear - 3; y <= baseYear + 7; y++) {
      yearOptions.push(`<option value="${y}" ${y === viewYear ? 'selected' : ''}>${y}</option>`);
    }

    const monthOptions = MONTH_NAMES.map(
      (name, idx) => `<option value="${idx}" ${idx === viewMonth ? 'selected' : ''}>${name}</option>`
    ).join('');

    const pagesOptions = (App.state.pages || [])
      .slice()
      .sort((a, b) => (a.title || '').localeCompare(b.title || ''))
      .map(p => {
        const selected = editingItem && editingItem.linkedPageId === p.id ? 'selected' : '';
        return `<option value="${App.escapeHtml(p.id)}" ${selected}>${App.escapeHtml((p.icon || '📄') + ' ' + (p.title || 'Untitled'))}</option>`;
      })
      .join('');

    const formStartDate = activeSelectedDates[0] || selectedDate;
    const formEndDate = contiguousSelected && activeSelectedDates.length > 1
      ? activeSelectedDates[activeSelectedDates.length - 1]
      : (activeSelectedDates.length === 1 ? activeSelectedDates[0] : '');
    const formTitle = editingItem ? editingItem.title : '';
    const formKind = editingItem ? (editingItem.kind || 'plan') : 'plan';
    const formPriority = editingItem ? (editingItem.priority || 'medium') : 'medium';
    const formTime = editingItem ? (editingItem.time || '') : '';
    const formNotes = editingItem ? (editingItem.notes || '') : '';
    const expandExtra = Boolean(showFormDetails || editingItem || formTime || formNotes || (editingItem && editingItem.linkedPageId));

    container.innerHTML = `
      <div class="cal-shell">
        <div class="cal-header">
          <div class="cal-title-wrap">
            <div class="cal-header-icon">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>
            </div>
            <div>
              <h2>Calendar</h2>
              <div class="cal-stats-line">
                <span><strong>${totalPending}</strong> planned</span>
                <span class="cal-stats-sep">·</span>
                <span><strong>${totalGoalsPending}</strong> active goals</span>
                <span class="cal-stats-sep">·</span>
                <span><strong>${totalDone}</strong> completed</span>
              </div>
            </div>
          </div>

          <div class="cal-toolbar">
            <div class="cal-nav-group">
              <button type="button" class="cal-nav-btn" id="cal-prev-month" title="Previous month" aria-label="Previous month">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"></polyline></svg>
              </button>
              <button type="button" class="cal-nav-btn cal-today-inline" id="cal-today-btn">Today</button>
              <button type="button" class="cal-nav-btn" id="cal-next-month" title="Next month" aria-label="Next month">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>
              </button>
            </div>
            <div class="cal-nav-group">
              <select id="cal-month-select" class="cal-month-select" aria-label="Month">${monthOptions}</select>
              <select id="cal-year-select" class="cal-year-select" aria-label="Year">${yearOptions.join('')}</select>
            </div>
            <button type="button" class="hub-btn ${isMultiSelectMode ? 'active' : ''}" id="cal-multiselect-btn" title="Click multiple days on the calendar (or Ctrl+Click / Shift+Click)">
              ${isMultiSelectMode ? 'Multi-Day Pick On' : 'Pick Multiple Days'}
            </button>
            <button type="button" class="primary-btn" id="cal-quick-focus-btn">+ New Plan</button>
          </div>
        </div>

        <div class="cal-filters-bar">
          <div class="cal-filter-pills">
            ${[
              { id: 'all', label: 'All', dot: '' },
              { id: 'plan', label: 'Plans', dot: 'kind-plan' },
              { id: 'goal', label: 'Goals', dot: 'kind-goal' },
              { id: 'milestone', label: 'Milestones', dot: 'kind-milestone' },
              { id: 'reminder', label: 'Reminders', dot: 'kind-reminder' },
            ].map(f => `
              <button type="button" class="cal-filter-pill ${kindFilter === f.id ? 'active' : ''}" data-kind="${f.id}">
                ${f.dot ? `<span class="cal-dot ${f.dot}"></span>` : ''}${f.label}
              </button>
            `).join('')}
          </div>
          <div class="cal-filter-right">
            <div class="cal-search-wrap">
              <svg class="cal-search-icon" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
              <input type="text" id="cal-search-input" class="cal-search-input" placeholder="Search plans &amp; goals…" value="${App.escapeHtml(searchQuery)}" />
            </div>
            <label class="cal-toggle-label">
              <input type="checkbox" id="cal-show-completed" ${showCompleted ? 'checked' : ''} />
              Show completed
            </label>
          </div>
        </div>

        <div class="cal-workspace">
          <div class="cal-grid-card">
            <div class="cal-weekdays">
              ${WEEKDAYS.map(day => `<div class="cal-weekday">${day}</div>`).join('')}
            </div>
            <div class="cal-days-grid">
              ${cells.map(cell => {
                const items = byDate.get(cell.dateStr) || [];
                const visible = items.slice(0, 3);
                const hiddenCount = items.length - visible.length;
                const isSelectedPrimary = cell.dateStr === selectedDate;
                const isMultiSel = activeSelectedDates.length > 1 && selectedSet.has(cell.dateStr);
                const cls = [
                  'cal-day-cell',
                  cell.inCurrentMonth ? '' : 'other-month',
                  cell.dateStr === todayStr ? 'today' : '',
                  isSelectedPrimary ? 'selected' : '',
                  isMultiSel ? 'multi-selected' : '',
                ].filter(Boolean).join(' ');

                return `
                  <div class="${cls}" data-date="${cell.dateStr}">
                    <div class="cal-day-top">
                      <span class="cal-day-num-wrap">
                        <span class="cal-day-num">${cell.dayNum}</span>
                        ${dailyNoteDates.has(cell.dateStr) ? '<span class="cal-daily-dot" title="Daily note exists"></span>' : ''}
                      </span>
                      <button type="button" class="cal-day-add-btn" data-add-date="${cell.dateStr}" title="Add plan or goal">+</button>
                    </div>
                    <div class="cal-day-events">
                      ${visible.map(ev => {
                        const meta = PLAN_KINDS[ev.kind] || PLAN_KINDS.plan;
                        const evDates = getPlanDates(ev);
                        const spanCls = getChipSpanClass(evDates, cell.dateStr);
                        const spanTip = evDates.length > 1 ? ` (${formatPlanSpanLabel(evDates)})` : '';
                        return `
                          <div
                            class="cal-event-chip ${meta.chipClass} ${spanCls}${ev.completed ? ' completed' : ''}"
                            draggable="true"
                            data-plan-id="${App.escapeHtml(ev.id)}"
                            data-source-date="${cell.dateStr}"
                            title="${App.escapeHtml(ev.title + spanTip)}"
                          >
                            <span class="cal-dot ${meta.chipClass}"></span>
                            ${ev.time ? `<span class="cal-event-chip-time">${App.escapeHtml(ev.time)}</span>` : ''}
                            <span class="cal-event-chip-title">${App.escapeHtml(ev.title)}</span>
                            ${evDates.length > 1 ? `<span class="cal-event-chip-span">${evDates.length}d</span>` : ''}
                          </div>
                        `;
                      }).join('')}
                      ${hiddenCount > 0 ? `<div class="cal-more-count">+${hiddenCount} more</div>` : ''}
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>

          <aside class="cal-side-panel">
            <div class="cal-panel-card">
              <div class="cal-day-header">
                <div>
                  <div class="cal-day-heading">${App.escapeHtml(formatFullDate(selectedDate))}</div>
                  <div class="cal-day-rel">${App.escapeHtml(formatRelativeDay(selectedDate))}</div>
                </div>
                <button type="button" class="cal-mini-btn" id="cal-open-daily-btn" title="Open or create note for this date">
                  Daily Note
                </button>
              </div>

              <form id="cal-plan-form" class="cal-form">
                <input
                  type="text"
                  id="cal-plan-title"
                  class="cal-form-input"
                  placeholder="Plan something or set a goal…"
                  value="${App.escapeHtml(formTitle)}"
                  required
                />
                <div class="cal-form-row">
                  <select id="cal-plan-kind" class="cal-form-select" aria-label="Type">
                    <option value="plan" ${formKind === 'plan' ? 'selected' : ''}>Plan</option>
                    <option value="goal" ${formKind === 'goal' ? 'selected' : ''}>Goal</option>
                    <option value="milestone" ${formKind === 'milestone' ? 'selected' : ''}>Milestone</option>
                    <option value="reminder" ${formKind === 'reminder' ? 'selected' : ''}>Reminder</option>
                  </select>
                  <select id="cal-plan-priority" class="cal-form-select" aria-label="Priority">
                    <option value="medium" ${formPriority === 'medium' ? 'selected' : ''}>Medium Priority</option>
                    <option value="high" ${formPriority === 'high' ? 'selected' : ''}>High Priority</option>
                    <option value="low" ${formPriority === 'low' ? 'selected' : ''}>Low Priority</option>
                  </select>
                </div>
                <div class="cal-form-row">
                  <label class="cal-date-field">
                    <span>Start Date</span>
                    <input type="date" id="cal-plan-date" class="cal-form-input" value="${App.escapeHtml(formStartDate)}" aria-label="Start Date" />
                  </label>
                  <label class="cal-date-field">
                    <span>End Date</span>
                    <input type="date" id="cal-plan-end-date" class="cal-form-input" value="${App.escapeHtml(formEndDate)}" min="${App.escapeHtml(formStartDate)}" aria-label="End Date" />
                  </label>
                </div>
                ${activeSelectedDates.length > 1 ? `
                  <div class="cal-selected-days-box">
                    <div class="cal-selected-days-head">
                      <span>Selected Days (${activeSelectedDates.length})</span>
                      <button type="button" id="cal-clear-multiday" class="cal-link-btn">Reset to single day</button>
                    </div>
                    <div class="cal-selected-days-chips">
                      ${activeSelectedDates.slice(0, 12).map(d => `
                        <span class="cal-selected-day-chip">
                          ${App.escapeHtml(formatShortDate(d))}
                          <button type="button" class="cal-remove-day-btn" data-remove-date="${App.escapeHtml(d)}" title="Remove day">×</button>
                        </span>
                      `).join('')}
                      ${activeSelectedDates.length > 12 ? `<span class="cal-more-count">+${activeSelectedDates.length - 12} more</span>` : ''}
                    </div>
                  </div>
                ` : '<div class="cal-multiselect-hint">Ctrl+Click or Shift+Click calendar days for multi-day plans.</div>'}
                <div class="cal-form-extra ${expandExtra ? '' : 'hidden'}" id="cal-form-extra">
                  <div class="cal-form-row">
                    <input type="time" id="cal-plan-time" class="cal-form-input" value="${App.escapeHtml(formTime)}" aria-label="Time" />
                    <select id="cal-plan-link" class="cal-form-select" aria-label="Link to page">
                      <option value="">Link a page…</option>
                      ${pagesOptions}
                    </select>
                  </div>
                  <textarea id="cal-plan-notes" class="cal-form-textarea" placeholder="Notes, milestones, or target criteria…">${App.escapeHtml(formNotes)}</textarea>
                </div>
                <div class="cal-form-footer">
                  <button type="button" id="cal-toggle-details" class="cal-link-btn">${expandExtra ? 'Less options' : '+ Time, notes & page link'}</button>
                  <div class="cal-form-actions">
                    ${editingItem ? '<button type="button" id="cal-cancel-edit" class="cal-mini-btn">Cancel</button>' : ''}
                    <button type="submit" class="primary-btn">${editingItem ? 'Save' : (activeSelectedDates.length > 1 ? `Add to ${activeSelectedDates.length} Days` : 'Add Plan')}</button>
                  </div>
                </div>
              </form>

              <div class="cal-section-title">
                <span>Scheduled for ${App.escapeHtml(formatShortDate(selectedDate))}</span>
                <span class="cal-section-count">${dayItems.length}</span>
              </div>

              <div class="cal-agenda-list">
                ${dayItems.length === 0
                  ? '<div class="cal-empty-hint">Nothing scheduled for this day yet.</div>'
                  : dayItems.map(item => {
                      const meta = PLAN_KINDS[item.kind] || PLAN_KINDS.plan;
                      const linkedPage = item.linkedPageId ? App.getPage(item.linkedPageId) : null;
                      const prio = item.priority || 'medium';
                      const itemDates = getPlanDates(item);
                      return `
                        <div class="cal-agenda-item${item.completed ? ' completed' : ''}">
                          <input type="checkbox" class="cal-agenda-check" data-toggle-id="${App.escapeHtml(item.id)}" ${item.completed ? 'checked' : ''} />
                          <div class="cal-agenda-body">
                            <div class="cal-agenda-meta">
                              <span class="cal-kind-badge ${meta.chipClass}"><span class="cal-dot ${meta.chipClass}"></span>${meta.label}</span>
                              ${itemDates.length > 1 ? `<span class="cal-span-badge">${App.escapeHtml(formatPlanSpanLabel(itemDates))}</span>` : ''}
                              ${prio === 'high' ? '<span class="cal-priority-badge cal-priority-high">High</span>' : ''}
                              ${item.time ? `<span class="cal-time-badge">${App.escapeHtml(item.time)}</span>` : ''}
                            </div>
                            <div class="cal-agenda-title">${App.escapeHtml(item.title)}</div>
                            ${item.notes ? `<div class="cal-agenda-notes">${App.escapeHtml(item.notes)}</div>` : ''}
                            <div class="cal-agenda-actions">
                              ${linkedPage
                                ? `<button type="button" class="cal-mini-btn" data-open-page="${App.escapeHtml(linkedPage.id)}">${App.escapeHtml(linkedPage.title || 'Untitled')}</button>`
                                : `<button type="button" class="cal-mini-btn" data-create-note="${App.escapeHtml(item.id)}">+ Note</button>`
                              }
                              <button type="button" class="cal-mini-btn" data-edit-id="${App.escapeHtml(item.id)}">Edit</button>
                              <button type="button" class="cal-mini-btn danger" data-delete-id="${App.escapeHtml(item.id)}">Delete</button>
                            </div>
                          </div>
                        </div>
                      `;
                    }).join('')
                }
              </div>
            </div>

            <div class="cal-panel-card">
              <div class="cal-section-title">
                <span>Upcoming Plans &amp; Goals</span>
                <span class="cal-section-count">${upcomingPending.length}</span>
              </div>
              <div class="cal-upcoming-list">
                ${upcomingPending.length === 0
                  ? '<div class="cal-empty-hint">No upcoming plans yet. Select any future date to plan ahead.</div>'
                  : upcomingPending.slice(0, 20).map(({ plan, dates, nextDate }) => {
                      const meta = PLAN_KINDS[plan.kind] || PLAN_KINDS.plan;
                      const dateLabel = dates.length > 1
                        ? `${formatShortDate(dates[0])}–${formatShortDate(dates[dates.length - 1])} (${dates.length}d)`
                        : `${formatShortDate(nextDate)} · ${formatRelativeDay(nextDate)}`;
                      return `
                        <button type="button" class="cal-upcoming-item" data-jump-date="${App.escapeHtml(nextDate)}">
                          <span class="cal-upcoming-left">
                            <span class="cal-dot ${meta.chipClass}"></span>
                            <span class="cal-upcoming-title">${App.escapeHtml(plan.title)}</span>
                          </span>
                          <span class="cal-upcoming-date">${App.escapeHtml(dateLabel)}</span>
                        </button>
                      `;
                    }).join('')
                }
              </div>
            </div>
          </aside>
        </div>
      </div>
    `;

    bindViewEvents(container);
    App.refreshIcons();
  }

  function bindViewEvents(container) {
    const prevBtn = document.getElementById('cal-prev-month');
    const nextBtn = document.getElementById('cal-next-month');
    const todayBtn = document.getElementById('cal-today-btn');
    const multiSelectBtn = document.getElementById('cal-multiselect-btn');
    const monthSelect = document.getElementById('cal-month-select');
    const yearSelect = document.getElementById('cal-year-select');
    const quickFocusBtn = document.getElementById('cal-quick-focus-btn');
    const searchInput = document.getElementById('cal-search-input');
    const showCompletedEl = document.getElementById('cal-show-completed');
    const openDailyBtn = document.getElementById('cal-open-daily-btn');
    const planForm = document.getElementById('cal-plan-form');
    const startDateInput = document.getElementById('cal-plan-date');
    const endDateInput = document.getElementById('cal-plan-end-date');
    const clearMultiDayBtn = document.getElementById('cal-clear-multiday');
    const toggleDetailsBtn = document.getElementById('cal-toggle-details');
    const cancelEditBtn = document.getElementById('cal-cancel-edit');

    if (prevBtn) prevBtn.addEventListener('click', () => shiftMonth(-1));
    if (nextBtn) nextBtn.addEventListener('click', () => shiftMonth(1));
    if (todayBtn) todayBtn.addEventListener('click', goToToday);
    if (multiSelectBtn) multiSelectBtn.addEventListener('click', () => setMultiSelectMode(!isMultiSelectMode));

    if (monthSelect) {
      monthSelect.addEventListener('change', (e) => {
        viewMonth = Number(e.target.value);
        render();
      });
    }
    if (yearSelect) {
      yearSelect.addEventListener('change', (e) => {
        viewYear = Number(e.target.value);
        render();
      });
    }
    if (quickFocusBtn) {
      quickFocusBtn.addEventListener('click', () => {
        editingPlanId = null;
        render();
        const titleInput = document.getElementById('cal-plan-title');
        if (titleInput) titleInput.focus();
      });
    }

    container.querySelectorAll('.cal-filter-pill[data-kind]').forEach((btn) => {
      btn.addEventListener('click', () => {
        kindFilter = btn.dataset.kind || 'all';
        render();
      });
    });

    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        const pos = e.target.selectionStart;
        searchQuery = e.target.value;
        render();
        const nextInput = document.getElementById('cal-search-input');
        if (nextInput) {
          nextInput.focus();
          if (typeof pos === 'number') nextInput.setSelectionRange(pos, pos);
        }
      });
    }

    if (showCompletedEl) {
      showCompletedEl.addEventListener('change', (e) => {
        showCompleted = Boolean(e.target.checked);
        render();
      });
    }

    if (openDailyBtn) {
      openDailyBtn.addEventListener('click', () => openOrCreateDailyNoteForDate(selectedDate));
    }

    if (clearMultiDayBtn) {
      clearMultiDayBtn.addEventListener('click', () => {
        selectedDates = [selectedDate];
        isMultiSelectMode = false;
        render();
      });
    }

    if (toggleDetailsBtn) {
      toggleDetailsBtn.addEventListener('click', () => {
        showFormDetails = !showFormDetails;
        const extra = document.getElementById('cal-form-extra');
        if (extra) extra.classList.toggle('hidden', !showFormDetails);
        toggleDetailsBtn.textContent = showFormDetails ? 'Less options' : '+ Time, notes & page link';
      });
    }

    const handleRangeInputChange = () => {
      const startVal = startDateInput ? startDateInput.value : '';
      const endVal = endDateInput ? endDateInput.value : '';
      if (!parseDateParts(startVal)) return;
      if (parseDateParts(endVal) && endVal >= startVal) {
        selectDateRange(startVal, endVal, true);
      } else {
        selectDate(startVal, true);
      }
    };

    if (startDateInput) startDateInput.addEventListener('change', handleRangeInputChange);
    if (endDateInput) endDateInput.addEventListener('change', handleRangeInputChange);

    container.querySelectorAll('.cal-remove-day-btn[data-remove-date]').forEach((btn) => {
      btn.addEventListener('click', () => toggleDateSelection(btn.dataset.removeDate, true));
    });

    if (cancelEditBtn) {
      cancelEditBtn.addEventListener('click', () => {
        editingPlanId = null;
        showFormDetails = false;
        selectedDates = [selectedDate];
        render();
      });
    }

    if (planForm) {
      planForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const startVal = startDateInput?.value || selectedDate;
        const endVal = endDateInput?.value || '';
        const payloadDates = selectedDates.length > 1
          ? normalizeDateList(selectedDates)
          : (parseDateParts(endVal) && endVal >= startVal ? expandDateRange(startVal, endVal) : [startVal]);
        addOrUpdatePlan({
          title: document.getElementById('cal-plan-title')?.value,
          kind: document.getElementById('cal-plan-kind')?.value,
          priority: document.getElementById('cal-plan-priority')?.value,
          date: payloadDates[0],
          endDate: payloadDates[payloadDates.length - 1],
          dates: payloadDates,
          time: document.getElementById('cal-plan-time')?.value,
          linkedPageId: document.getElementById('cal-plan-link')?.value || null,
          notes: document.getElementById('cal-plan-notes')?.value,
        });
      });
    }

    container.querySelectorAll('.cal-day-cell[data-date]').forEach((cell) => {
      const dateStr = cell.dataset.date;
      cell.addEventListener('click', (e) => {
        const addBtn = e.target.closest('.cal-day-add-btn');
        if (addBtn) {
          e.stopPropagation();
          editingPlanId = null;
          selectDate(addBtn.dataset.addDate || dateStr, true);
          const titleInput = document.getElementById('cal-plan-title');
          if (titleInput) titleInput.focus();
          return;
        }
        if (e.shiftKey) {
          selectDateRange(selectedDate, dateStr, true);
        } else if (e.ctrlKey || e.metaKey || isMultiSelectMode) {
          toggleDateSelection(dateStr, true);
        } else {
          selectDate(dateStr, true);
        }
      });

      cell.addEventListener('dblclick', () => {
        editingPlanId = null;
        selectDate(dateStr, true);
        const titleInput = document.getElementById('cal-plan-title');
        if (titleInput) titleInput.focus();
      });

      cell.addEventListener('dragover', (e) => {
        if (!e.dataTransfer || !Array.from(e.dataTransfer.types).includes('text/calendar-plan-id')) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        cell.classList.add('drag-over-day');
      });

      cell.addEventListener('dragleave', (e) => {
        if (!cell.contains(e.relatedTarget)) {
          cell.classList.remove('drag-over-day');
        }
      });

      cell.addEventListener('drop', (e) => {
        if (!e.dataTransfer || !Array.from(e.dataTransfer.types).includes('text/calendar-plan-id')) return;
        e.preventDefault();
        cell.classList.remove('drag-over-day');
        const planId = e.dataTransfer.getData('text/calendar-plan-id') || draggingPlanId;
        const srcDate = e.dataTransfer.getData('text/calendar-source-date') || draggingSourceDate;
        if (planId) movePlanToDate(planId, dateStr, srcDate);
      });
    });

    container.querySelectorAll('.cal-event-chip[data-plan-id]').forEach((chip) => {
      const planId = chip.dataset.planId;
      const srcDate = chip.dataset.sourceDate || null;
      chip.addEventListener('dragstart', (e) => {
        e.stopPropagation();
        draggingPlanId = planId;
        draggingSourceDate = srcDate;
        if (e.dataTransfer) {
          e.dataTransfer.setData('text/calendar-plan-id', planId);
          if (srcDate) e.dataTransfer.setData('text/calendar-source-date', srcDate);
          e.dataTransfer.setData('text/plain', planId);
          e.dataTransfer.effectAllowed = 'move';
        }
      });
      chip.addEventListener('dragend', () => {
        draggingPlanId = null;
        draggingSourceDate = null;
        container.querySelectorAll('.drag-over-day').forEach(el => el.classList.remove('drag-over-day'));
      });
    });

    container.querySelectorAll('.cal-agenda-check[data-toggle-id]').forEach((cb) => {
      cb.addEventListener('change', () => togglePlanCompleted(cb.dataset.toggleId));
    });

    container.querySelectorAll('[data-edit-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        editingPlanId = btn.dataset.editId;
        showFormDetails = true;
        const item = getPlans().find(p => p.id === editingPlanId);
        if (item) {
          selectedDates = getPlanDates(item);
          if (selectedDates.length > 0 && !selectedDates.includes(selectedDate)) {
            selectedDate = selectedDates[0];
          }
        }
        render();
        const titleInput = document.getElementById('cal-plan-title');
        if (titleInput) titleInput.focus();
      });
    });

    container.querySelectorAll('[data-delete-id]').forEach((btn) => {
      btn.addEventListener('click', () => deletePlan(btn.dataset.deleteId));
    });

    container.querySelectorAll('[data-open-page]').forEach((btn) => {
      btn.addEventListener('click', () => App.navigateToPage(btn.dataset.openPage));
    });

    container.querySelectorAll('[data-create-note]').forEach((btn) => {
      btn.addEventListener('click', () => createLinkedNoteForPlan(btn.dataset.createNote));
    });

    container.querySelectorAll('[data-jump-date]').forEach((btn) => {
      btn.addEventListener('click', () => selectDate(btn.dataset.jumpDate, true));
    });
  }

  function init() {
    const btnSidebar = document.getElementById('btn-calendar-view');
    if (btnSidebar) {
      btnSidebar.addEventListener('click', () => openCalendarView());
    }

    const btnWelcome = document.getElementById('btn-welcome-calendar');
    if (btnWelcome) {
      btnWelcome.addEventListener('click', () => openCalendarView());
    }

    updateCalendarBadge();
  }

  return {
    init,
    render,
    openCalendarView,
    selectDate,
    toggleDateSelection,
    selectDateRange,
    setMultiSelectMode,
    getSelectedDates,
    shiftMonth,
    goToToday,
    addOrUpdatePlan,
    togglePlanCompleted,
    deletePlan,
    movePlanToDate,
    getPlanDates,
    expandDateRange,
    updateCalendarBadge,
    getState: () => ({
      viewYear,
      viewMonth,
      selectedDate,
      selectedDates: [...selectedDates],
      isMultiSelectMode,
      kindFilter,
      showCompleted,
      searchQuery,
      editingPlanId,
    }),
  };
})();

window.CalendarModule = CalendarModule;
