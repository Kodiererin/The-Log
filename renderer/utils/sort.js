/* ─────────────────────────────────────────────────────────────
   UTILS/SORT.JS — Shared Page & Folder Sorting Utilities
   ───────────────────────────────────────────────────────────── */

'use strict';

const SortUtils = (() => {
  const SORT_ORDER = ['manual', 'updated', 'created', 'alpha', 'pinned'];

  const SORT_LABELS = {
    manual:  'Manual',
    updated: 'Recent',
    created: 'Newest',
    alpha:   'A–Z',
    pinned:  'Pinned',
  };

  function sortPages(pages, mode = 'manual') {
    const list = [...(pages || [])];
    if (mode === 'updated') {
      return list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    }
    if (mode === 'created') {
      return list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    }
    if (mode === 'alpha') {
      return list.sort((a, b) => (a.title || 'Untitled').localeCompare(b.title || 'Untitled'));
    }
    if (mode === 'pinned') {
      return list.sort((a, b) => {
        if (Boolean(a.bookmarked) !== Boolean(b.bookmarked)) return a.bookmarked ? -1 : 1;
        return (b.updatedAt || 0) - (a.updatedAt || 0);
      });
    }
    return list;
  }

  function getNextSortMode(currentMode = 'manual') {
    const idx = SORT_ORDER.indexOf(currentMode);
    return SORT_ORDER[(idx + 1) % SORT_ORDER.length];
  }

  function getSortLabel(mode = 'manual') {
    return SORT_LABELS[mode] || 'Manual';
  }

  return {
    SORT_ORDER,
    SORT_LABELS,
    sortPages,
    getNextSortMode,
    getSortLabel,
  };
})();

window.SortUtils = SortUtils;
