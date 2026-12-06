/* ─────────────────────────────────────────────────────────────
   SERVICES/EXPORTSERVICE.JS — Page & Notebook Export Service
   ───────────────────────────────────────────────────────────── */

'use strict';

const ExportService = (() => {
  function pageToHtmlAndMd(page) {
    let html = '';
    if (page && page.content) {
      try {
        const delta = JSON.parse(page.content);
        const tempQuill = new Quill(document.createElement('div'));
        tempQuill.setContents(delta);
        html = tempQuill.getSemanticHTML();
      } catch {
        html = `<p>${AppUtils.escapeHtml(String(page.content))}</p>`;
      }
    }

    let md = html;
    if (window.TurndownService) {
      const turndown = new window.TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced' });
      md = turndown.turndown(html);
    }
    return { html, md };
  }

  async function exportPageMarkdown(page) {
    if (!page || !window.TurndownService) return false;
    const { md } = pageToHtmlAndMd(page);
    try {
      const success = await StorageClient.exportMarkdown({ content: md, defaultTitle: page.title });
      if (success) AppUtils.showToast('Exported to Markdown');
      return success;
    } catch (err) {
      AppUtils.showToast('Export failed: ' + err.message);
      return false;
    }
  }

  async function exportPagePdf(page, isCurrentActive, navigateFn) {
    if (!page) return false;
    if (!isCurrentActive && navigateFn) {
      await navigateFn(page.id);
    }
    setTimeout(async () => {
      try {
        const success = await StorageClient.exportPdf({ defaultTitle: page.title });
        if (success) AppUtils.showToast('Exported to PDF');
      } catch (err) {
        AppUtils.showToast('Export failed: ' + err.message);
      }
    }, 800);
    return true;
  }

  async function exportNotebookMarkdown(folder, pages) {
    if (!folder) return false;
    if (!pages || pages.length === 0) {
      AppUtils.showToast('This notebook has no pages to export.');
      return false;
    }
    const payloadPages = pages.map(p => ({
      title: p.title || 'Untitled',
      contentMd: `# ${p.title || 'Untitled'}\n\n` + pageToHtmlAndMd(p).md,
    }));
    const res = await StorageClient.exportFolderMarkdown({ folderName: folder.name, pages: payloadPages });
    if (res && res.ok) {
      AppUtils.showToast(`Exported ${res.count} Markdown file(s) for "${folder.name}"`);
    }
    return res;
  }

  async function exportNotebookPdf(folder, pages) {
    if (!folder) return false;
    if (!pages || pages.length === 0) {
      AppUtils.showToast('This notebook has no pages to export.');
      return false;
    }

    const sections = pages.map(p => {
      const { html } = pageToHtmlAndMd(p);
      return `
        <article class="pdf-page">
          <h1>${AppUtils.escapeHtml(p.icon || '📄')} ${AppUtils.escapeHtml(p.title || 'Untitled')}</h1>
          <div class="pdf-body">${html}</div>
        </article>
      `;
    }).join('');

    const htmlDocument = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
      body { font-family: 'Segoe UI', Arial, sans-serif; color: #0f172a; margin: 36px; line-height: 1.6; }
      .cover { border-bottom: 2px solid #4f46e5; padding-bottom: 14px; margin-bottom: 28px; }
      .cover h1 { margin: 0; font-size: 26px; }
      .cover p { margin: 4px 0 0; color: #64748b; font-size: 13px; }
      .pdf-page { page-break-after: always; margin-bottom: 32px; }
      .pdf-page:last-child { page-break-after: auto; }
      .pdf-page h1 { font-size: 20px; border-bottom: 1px solid #e2e8f0; padding-bottom: 6px; }
      pre { background: #f1f5f9; padding: 12px; border-radius: 6px; overflow-x: auto; }
      blockquote { border-left: 3px solid #4f46e5; padding-left: 12px; color: #475569; }
      img { max-width: 100%; }
    </style></head><body>
      <div class="cover">
        <h1>${AppUtils.escapeHtml(folder.icon || '📁')} ${AppUtils.escapeHtml(folder.name)}</h1>
        <p>${pages.length} page(s) · Exported from The Logs</p>
      </div>
      ${sections}
    </body></html>`;

    const res = await StorageClient.exportFolderPdf({ folderName: folder.name, htmlDocument });
    if (res && res.ok) {
      AppUtils.showToast(`Exported "${folder.name}.pdf"`);
    }
    return res;
  }

  return {
    pageToHtmlAndMd,
    exportPageMarkdown,
    exportPagePdf,
    exportNotebookMarkdown,
    exportNotebookPdf,
  };
})();

window.ExportService = ExportService;
