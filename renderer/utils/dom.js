/* ─────────────────────────────────────────────────────────────
   UTILS/DOM.JS — Shared DOM, Formatting, and Delta Utilities
   ───────────────────────────────────────────────────────────── */

'use strict';

const AppUtils = (() => {
  let lucideScheduled = false;

  function refreshIcons() {
    if (lucideScheduled) return;
    lucideScheduled = true;
    requestAnimationFrame(() => {
      if (window.lucide && window.lucide.createIcons) {
        window.lucide.createIcons();
      }
      lucideScheduled = false;
    });
  }

  function generateId(prefix = 'id_') {
    return prefix + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  }

  function debounce(fn, delay) {
    let timer;
    return (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), delay);
    };
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.appendChild(document.createTextNode(String(str || '')));
    return div.innerHTML;
  }

  function extractPlainText(content) {
    if (!content) return '';
    try {
      const parsed = typeof content === 'string' ? JSON.parse(content) : content;
      const ops = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.ops) ? parsed.ops : null);
      if (ops) {
        return ops.map(op => (typeof op.insert === 'string' ? op.insert : '')).join('');
      }
    } catch (_) {
      // fallback to plain string
    }
    return String(content);
  }

  function getLocalDateString(date = new Date()) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function formatRelativeTime(ts) {
    if (!ts) return 'Just now';
    const diff = Date.now() - ts;
    if (diff < 60000) return 'Just now';
    if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
    if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
    return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }

  function showToast(message) {
    const existing = document.getElementById('app-toast');
    if (existing) existing.remove();

    const toast = document.createElement('div');
    toast.id = 'app-toast';
    toast.className = 'app-toast';
    toast.textContent = message;

    document.body.appendChild(toast);
    setTimeout(() => toast.classList.add('show'), 10);
    setTimeout(() => {
      toast.classList.remove('show');
      setTimeout(() => toast.remove(), 250);
    }, 3000);
  }

  return {
    refreshIcons,
    generateId,
    debounce,
    escapeHtml,
    extractPlainText,
    getLocalDateString,
    formatRelativeTime,
    showToast,
  };
})();

window.AppUtils = AppUtils;
