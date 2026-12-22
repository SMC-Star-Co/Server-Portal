/* Automatic version delivery: SSE-assisted checks with a polling fallback.
 * A refresh is deferred while a user is editing or uploading. */
(function(root){
  'use strict';
  const URL = '/api/app-version';
  const POLL_MS = 5000;
  const RETRY_MS = 1200;
  const IDLE_MS = 2500;
  let currentVersion = null;
  let pendingVersion = null;
  let checking = null;
  let reloading = false;
  let lastEditAt = 0;
  const dirtyForms = new WeakSet();
  let notice = null;

  function isVisible(el) {
    if (!el || !el.isConnected || el.hidden) return false;
    if (typeof el.getClientRects !== 'function' || !el.getClientRects().length) return false;
    const style = root.getComputedStyle?.(el);
    return !style || (style.display !== 'none' && style.visibility !== 'hidden');
  }

  function isUserEditing() {
    const doc = root.document;
    if (!doc || doc.visibilityState === 'prerender') return true;
    if (doc.querySelector('dialog[open]')) return true;
    for (const modal of doc.querySelectorAll('.modal-overlay')) if (isVisible(modal)) return true;

    // The media uploader can run asynchronous tasks behind a modal.
    try {
      if (typeof invoiceMedia !== 'undefined' &&
          (invoiceMedia.uploading || invoiceMedia.deleting || invoiceMedia.editSaving ||
           invoiceMedia.pending?.serial?.length || invoiceMedia.pending?.invoice?.length)) return true;
    } catch { return true; }

    for (const form of doc.querySelectorAll('form')) {
      if (dirtyForms.has(form) && isVisible(form)) return true;
    }
    const active = doc.activeElement;
    if (active && active.id !== 'globalSearch' && isVisible(active) &&
        active.matches?.('input:not([type="search"]):not([type="hidden"]), textarea, select, [contenteditable="true"]')) return true;

    return Date.now() - lastEditAt < IDLE_MS;
  }

  function createNotice() {
    if (notice && notice.isConnected) return notice;
    notice = root.document.createElement('div');
    notice.className = 'portal-update-notice';
    notice.setAttribute('role', 'status');
    notice.setAttribute('aria-live', 'polite');
    notice.textContent = 'نسخه جدید پورتال آماده است. پس از پایان ثبت، ویرایش یا آپلود، صفحه به‌صورت خودکار بروزرسانی می‌شود.';
    notice.hidden = true;
    root.document.body.appendChild(notice);
    return notice;
  }

  function applyUpdateIfSafe() {
    if (!pendingVersion || reloading) return false;
    if (isUserEditing()) {
      createNotice().hidden = false;
      return false;
    }
    reloading = true;
    if (notice) notice.hidden = true;
    root.location.reload();
    return true;
  }

  async function checkNow() {
    if (reloading || checking) return checking;
    checking = (async () => {
      try {
        const response = await root.fetch(URL, {
          method: 'GET',
          cache: 'no-store',
          credentials: 'same-origin',
          headers: {Accept: 'application/json'}
        });
        if (!response.ok) return;
        const payload = await response.json();
        if (!/^[a-f0-9]{64}$/.test(payload?.version || '')) return;
        if (currentVersion === null) {
          currentVersion = payload.version;
          return;
        }
        if (payload.version !== currentVersion) {
          pendingVersion = payload.version;
          applyUpdateIfSafe();
        }
      } catch {
        // During deployment the API may be unavailable; the next poll retries.
      }
    })();
    try { return await checking; }
    finally { checking = null; }
  }

  function onInput(event) {
    const target = event.target;
    if (!target || target.id === 'globalSearch' || target.closest?.('.top-search-wrap')) return;
    if (!target.matches?.('input,textarea,select,[contenteditable="true"]')) return;
    lastEditAt = Date.now();
    const form = target.closest?.('form');
    if (form) dirtyForms.add(form);
  }

  function start() {
    createNotice();
    root.document.addEventListener('input', onInput, true);
    root.document.addEventListener('change', onInput, true);
    root.document.addEventListener('visibilitychange', () => {
      if (root.document.visibilityState === 'visible') { checkNow(); applyUpdateIfSafe(); }
    });
    root.addEventListener('focus', () => { checkNow(); applyUpdateIfSafe(); });
    root.addEventListener('online', checkNow);
    root.setInterval(checkNow, POLL_MS);
    root.setInterval(applyUpdateIfSafe, RETRY_MS);
    // Establish the version in this browser tab as soon as the script is loaded.
    checkNow();
  }

  const api = {checkNow, applyUpdateIfSafe, isUserEditing, start};
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    root.PortalAutoUpdate = api;
    if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', start, {once:true});
    else start();
  }
})(typeof window !== 'undefined' ? window : globalThis);
