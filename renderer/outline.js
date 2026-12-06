/* ─────────────────────────────────────────────────────────────
   OUTLINE.JS — Auto-generated Table of Contents / Outline Panel
   Parses Quill headings and builds a live clickable outline
   ───────────────────────────────────────────────────────────── */

'use strict';

const OutlineModule = (() => {
  let isVisible = false;

  function init() {
    const closeBtn = document.getElementById('btn-close-outline');
    if (closeBtn) {
      closeBtn.addEventListener('click', hide);
    }
  }

  function toggle() {
    if (isVisible) {
      hide();
    } else {
      show();
    }
  }

  function show() {
    const panel = document.getElementById('outline-panel');
    if (panel) {
      panel.classList.remove('hidden');
      isVisible = true;
      update();
    }
  }

  function hide() {
    const panel = document.getElementById('outline-panel');
    if (panel) {
      panel.classList.add('hidden');
      isVisible = false;
    }
  }

  function updateFromDOM() {
    if (!isVisible) return;

    const list = document.getElementById('outline-list');
    if (!list) return;

    const editorEl = document.querySelector('.ql-editor');
    if (!editorEl) {
      list.innerHTML = '<li class="outline-empty">Editor not ready</li>';
      return;
    }

    const headingEls = editorEl.querySelectorAll('h1, h2, h3, h4');
    list.innerHTML = '';

    if (headingEls.length === 0) {
      list.innerHTML = '<li class="outline-empty">No headings found.<br><small>Use H1–H4 to organize your notes.</small></li>';
      return;
    }

    headingEls.forEach((el) => {
      const tag = el.tagName.toLowerCase();
      const level = parseInt(tag.replace('h', ''), 10);
      const text = el.textContent.trim();
      if (!text) return;

      const li = document.createElement('li');
      li.className = `outline-item outline-h${level}`;
      li.textContent = text;
      li.title = text;

      li.addEventListener('click', () => {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        const editorContainer = document.querySelector('.ql-editor');
        if (editorContainer) {
          editorContainer.scrollTop -= 48;
        }
      });

      list.appendChild(li);
    });
  }

  function update() {
    updateFromDOM();
  }

  return { init, toggle, show, hide, update };
})();


window.OutlineModule = OutlineModule;
