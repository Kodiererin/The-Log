const test = require('node:test');
const assert = require('node:assert/strict');
const { createRendererSandbox } = require('./helpers/domSandbox');

function setupCalendar() {
  const ctx = createRendererSandbox();
  ctx.runScript('renderer/utils/dom.js');
  ctx.runScript('renderer/utils/sort.js');
  ctx.runScript('renderer/services/storageClient.js');
  ctx.runScript('renderer/services/exportService.js');
  ctx.runScript('renderer/services/backupService.js');
  ctx.runScript('renderer/app.js');
  ctx.runScript('renderer/calendar.js');

  ctx.sandbox.App.state.pages = [
    { id: 'p1', title: 'Q1 Roadmap', icon: '🗺️', content: '' },
  ];
  ctx.sandbox.CalendarModule.init();
  return ctx;
}

test('CalendarModule creates, toggles, and deletes a single-day plan', () => {
  const { sandbox } = setupCalendar();
  const { App, CalendarModule } = sandbox;

  const empty = CalendarModule.addOrUpdatePlan({ title: '   ', date: '2026-12-15' });
  assert.equal(empty, null);
  assert.equal(App.state.calendarPlans.length, 0);

  const plan = CalendarModule.addOrUpdatePlan({
    title: 'Ship v2 release',
    date: '2026-12-15',
    kind: 'goal',
    priority: 'high',
    time: '10:00',
    notes: 'Verify installer and release notes',
  });

  assert.ok(plan);
  assert.equal(App.state.calendarPlans.length, 1);
  assert.equal(plan.date, '2026-12-15');
  assert.equal(plan.endDate, '2026-12-15');
  assert.deepEqual(Array.from(CalendarModule.getPlanDates(plan)), ['2026-12-15']);
  assert.equal(plan.completed, false);

  CalendarModule.togglePlanCompleted(plan.id);
  assert.equal(plan.completed, true);
  assert.ok(plan.completedAt);

  CalendarModule.togglePlanCompleted(plan.id);
  assert.equal(plan.completed, false);
  assert.equal(plan.completedAt, null);

  CalendarModule.deletePlan(plan.id);
  assert.equal(App.state.calendarPlans.length, 0);
});

test('CalendarModule expands date ranges across month/year boundaries and creates multi-day plans', () => {
  const { sandbox, getElementById } = setupCalendar();
  const { App, CalendarModule } = sandbox;

  const range = Array.from(CalendarModule.expandDateRange('2026-12-30', '2027-01-02'));
  assert.deepEqual(range, ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);

  // Reversed start/end still expands chronologically
  const reversed = Array.from(CalendarModule.expandDateRange('2027-01-02', '2026-12-30'));
  assert.deepEqual(reversed, range);

  const multiPlan = CalendarModule.addOrUpdatePlan({
    title: 'Year-End Launch Sprint',
    date: '2026-12-30',
    endDate: '2027-01-02',
    kind: 'milestone',
    priority: 'high',
  });

  assert.equal(multiPlan.date, '2026-12-30');
  assert.equal(multiPlan.endDate, '2027-01-02');
  assert.deepEqual(Array.from(CalendarModule.getPlanDates(multiPlan)), range);

  // Rendered on calendar cells for December 2026 (30th & 31st and Jan 1st/2nd in 42-day grid)
  CalendarModule.selectDate('2026-12-30', true);
  const html = getElementById('calendar-view').innerHTML;
  assert.match(html, /Year-End Launch Sprint/);
  assert.match(html, /4d/);
  assert.equal(App.state.calendarPlans.length, 1);
});

test('CalendarModule supports picking arbitrary non-consecutive days and range selection', () => {
  const { sandbox, getElementById } = setupCalendar();
  const { CalendarModule } = sandbox;

  CalendarModule.selectDate('2026-12-14', false);
  CalendarModule.setMultiSelectMode(true, false);
  CalendarModule.toggleDateSelection('2026-12-16', false);
  CalendarModule.toggleDateSelection('2026-12-18', false);

  assert.deepEqual(Array.from(CalendarModule.getSelectedDates()), ['2026-12-14', '2026-12-16', '2026-12-18']);

  // Toggling an already selected day removes it; last remaining day cannot be removed
  CalendarModule.toggleDateSelection('2026-12-16', false);
  assert.deepEqual(Array.from(CalendarModule.getSelectedDates()), ['2026-12-14', '2026-12-18']);

  const pickedPlan = CalendarModule.addOrUpdatePlan({
    title: 'Gym & Strength Session',
    dates: CalendarModule.getSelectedDates(),
    kind: 'goal',
  });

  assert.deepEqual(Array.from(CalendarModule.getPlanDates(pickedPlan)), ['2026-12-14', '2026-12-18']);
  // Multi-select mode resets after scheduling
  assert.equal(CalendarModule.getState().isMultiSelectMode, false);

  // Shift+Click style range selection
  CalendarModule.selectDateRange('2026-12-20', '2026-12-22', true);
  assert.deepEqual(Array.from(CalendarModule.getSelectedDates()), ['2026-12-20', '2026-12-21', '2026-12-22']);
  const html = getElementById('calendar-view').innerHTML;
  assert.match(html, /Selected Days \(3\)/);
  assert.match(html, /Add to 3 Days/);
});

test('CalendarModule reschedules multi-day plans preserving span offset via movePlanToDate', () => {
  const { sandbox } = setupCalendar();
  const { CalendarModule } = sandbox;

  const plan = CalendarModule.addOrUpdatePlan({
    title: 'Design Review Week',
    dates: ['2026-12-10', '2026-12-11', '2026-12-12'],
    kind: 'plan',
  });

  // Dragging from Dec 11 to Dec 15 (+4 days) shifts all 3 dates by +4 days
  CalendarModule.movePlanToDate(plan.id, '2026-12-15', '2026-12-11');
  assert.deepEqual(Array.from(CalendarModule.getPlanDates(plan)), ['2026-12-14', '2026-12-15', '2026-12-16']);
  assert.equal(plan.date, '2026-12-14');
  assert.equal(plan.endDate, '2026-12-16');
});

test('CalendarModule updates today badge including multi-day plans spanning today', () => {
  const { sandbox, getElementById } = setupCalendar();
  const { AppUtils, CalendarModule } = sandbox;

  const today = AppUtils.getLocalDateString();
  const parts = today.split('-').map(Number);
  const yesterday = AppUtils.getLocalDateString(new Date(parts[0], parts[1] - 1, parts[2] - 1));
  const tomorrow = AppUtils.getLocalDateString(new Date(parts[0], parts[1] - 1, parts[2] + 1));

  const p = CalendarModule.addOrUpdatePlan({
    title: 'Multi-day Focus Goal',
    date: yesterday,
    endDate: tomorrow,
    kind: 'goal',
  });

  const badge = getElementById('calendar-today-badge');
  assert.equal(badge.textContent, '1');
  assert.equal(badge.classList.contains('hidden'), false);

  CalendarModule.togglePlanCompleted(p.id);
  assert.equal(badge.classList.contains('hidden'), true);
});

test('CalendarModule navigates view, shifts months across years, and integrates with BackupService', () => {
  const { sandbox, getElementById } = setupCalendar();
  const { App, BackupService, CalendarModule } = sandbox;

  CalendarModule.openCalendarView('2026-12-13');
  assert.equal(App.state.activeView, 'calendar-view');
  assert.equal(getElementById('calendar-view').classList.contains('hidden'), false);
  assert.equal(getElementById('btn-calendar-view').classList.contains('active'), true);

  CalendarModule.shiftMonth(1);
  assert.equal(CalendarModule.getState().viewYear, 2027);
  assert.equal(CalendarModule.getState().viewMonth, 0);

  CalendarModule.shiftMonth(-2);
  assert.equal(CalendarModule.getState().viewYear, 2026);
  assert.equal(CalendarModule.getState().viewMonth, 10);

  CalendarModule.addOrUpdatePlan({ title: 'Backup Check Plan', date: '2026-11-20' });
  const payload = BackupService.buildBackupPayload(App.state);
  assert.equal(payload.calendarPlans.length, 1);
  assert.equal(payload.calendarPlans[0].title, 'Backup Check Plan');
});
