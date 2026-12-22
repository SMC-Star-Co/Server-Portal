'use strict';

// Runtime version fingerprint of the files Nginx serves. No GitHub token,
// database table, or manual version bump is required for each deployment.
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const DEFAULT_INTERVAL_MS = 2500;
const DEFAULT_SETTLE_MS = 1200;

function frontendPath() {
  return process.env.PORTAL_FRONTEND_PATH ||
    path.resolve(__dirname, '..', '..', 'frontend');
}

async function readVersion(root = frontendPath()) {
  const digest = crypto.createHash('sha256');
  let files = 0;

  async function visit(dir, relative = '') {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name, 'en'));
    for (const entry of entries) {
      const rel = relative ? relative + '/' + entry.name : entry.name;
      if (entry.isDirectory()) {
        // Regression tests are not user-facing files; updating tests alone
        // must not refresh active sessions.
        if (relative === '' && entry.name === 'test') continue;
        await visit(path.join(dir, entry.name), rel);
      } else if (entry.isFile()) {
        digest.update(rel);
        digest.update('\0');
        digest.update(await fs.readFile(path.join(dir, entry.name)));
        digest.update('\0');
        files += 1;
      }
    }
  }
  await visit(root);
  if (!files) throw new Error('Frontend assets are not available');
  return digest.digest('hex');
}

function createAppVersionTracker({
  root = frontendPath(),
  broadcast = () => {},
  intervalMs = DEFAULT_INTERVAL_MS,
  settleMs = DEFAULT_SETTLE_MS,
  now = () => Date.now(),
  logger = console
} = {}) {
  let version = null;
  let candidate = null;
  let candidateAt = 0;
  let ongoing = null;
  let closed = false;

  async function check() {
    if (closed) return version;
    if (ongoing) return ongoing;
    ongoing = (async () => {
      const observed = await readVersion(root);
      if (version === null) {
        version = observed;
        return version;
      }
      if (observed === version) {
        candidate = null;
        return version;
      }
      if (candidate !== observed) {
        candidate = observed;
        candidateAt = now();
        return version;
      }
      if (now() - candidateAt >= settleMs) {
        version = observed;
        candidate = null;
        // Only an invalidation event; users fetch the new version securely.
        broadcast('app.version_changed');
      }
      return version;
    })();
    try { return await ongoing; }
    finally { ongoing = null; }
  }

  const timer = setInterval(() => {
    check().catch(err => logger.warn?.({ err }, 'Could not check frontend version'));
  }, intervalMs);
  timer.unref?.();

  return {
    check,
    async getVersion() { return version === null ? check() : version; },
    stop() { closed = true; clearInterval(timer); },
    get current() { return version; }
  };
}

module.exports = { readVersion, createAppVersionTracker, frontendPath };
