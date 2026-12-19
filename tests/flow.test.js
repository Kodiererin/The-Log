const test = require('node:test');
const assert = require('node:assert/strict');
const { createRendererSandbox } = require('./helpers/domSandbox');

test('FlowModule switches presets, adjusts minutes, resets, and toggles timer safely', () => {
  const { sandbox, getElementById, runScript } = createRendererSandbox();

  sandbox.App = {
    state: { activeView: 'editor', settings: {} },
    persistSettings: () => {},
    getLocalDateString: () => '2026-12-20',
    showToast: () => {},
    refreshIcons: () => {},
  };
  sandbox.window.App = sandbox.App;

  runScript('renderer/flow.js');
  const Flow = sandbox.window.FlowModule;
  assert.ok(Flow, 'FlowModule should attach to window');

  Flow.init();
  assert.equal(Flow.getState().currentPreset, 'focus');
  assert.equal(Flow.getState().totalSeconds, 25 * 60);

  Flow.setPreset('deep');
  assert.equal(Flow.getState().currentPreset, 'deep');
  assert.equal(Flow.getState().totalSeconds, 50 * 60);

  Flow.adjustMinutes(-10);
  assert.equal(Flow.getState().totalSeconds, 40 * 60);

  Flow.adjustMinutes(200);
  assert.equal(Flow.getState().totalSeconds, 120 * 60);

  Flow.adjustMinutes(-999);
  assert.equal(Flow.getState().totalSeconds, 60);

  Flow.setPreset('break');
  assert.equal(Flow.getState().totalSeconds, 5 * 60);
  assert.equal(getElementById('flow-time-display').textContent, '05:00');

  Flow.toggleTimer();
  assert.equal(Flow.getState().isRunning, true);
  Flow.toggleTimer();
  assert.equal(Flow.getState().isRunning, false);

  Flow.resetTimer();
  assert.equal(Flow.getState().remainingSeconds, 5 * 60);
});

test('FlowModule toggles popover and handles missing AudioContext gracefully', () => {
  const { sandbox, getElementById, runScript } = createRendererSandbox();
  const toasts = [];

  sandbox.App = {
    state: { activeView: 'editor', settings: {} },
    persistSettings: () => {},
    getLocalDateString: () => '2026-12-20',
    showToast: (msg) => toasts.push(msg),
    refreshIcons: () => {},
  };
  sandbox.window.App = sandbox.App;

  runScript('renderer/flow.js');
  const Flow = sandbox.window.FlowModule;
  Flow.init();

  const pop = getElementById('flow-popover');
  pop.classList.add('hidden');
  Flow.togglePopover();
  assert.equal(pop.classList.contains('hidden'), false);
  Flow.togglePopover();
  assert.equal(pop.classList.contains('hidden'), true);

  Flow.toggleSound('rain');
  assert.equal(Flow.getState().activeSound, null);
  assert.ok(toasts.some(t => t.toLowerCase().includes('audio')));
});
