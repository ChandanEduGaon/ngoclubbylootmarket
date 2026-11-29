// SMM panel config + order placement for Telegram posts (views/reactions).
// Used by smmQueueService (worker) and the admin SMM settings.
const db = require('../config/database');
const crypto = require('crypto');

// Per-SMM-order pacing — every order placed against the panel waits a random
// 3–5s first so cheap panels don't drop bursts. Applied inside placeSmmOrder
// so every caller (predictions, winners batch, etc.) gets the same pacing.
const SMM_ORDER_DELAY_MIN_MS = 3000;
const SMM_ORDER_DELAY_MAX_MS = 5000;
// Hard cap on a single panel HTTP request so a hung/slow panel can't freeze
// the single SMM queue worker (and thus the whole queue) indefinitely.
const SMM_REQUEST_TIMEOUT_MS = 15000;
function randomSmmOrderDelayMs() {
  return SMM_ORDER_DELAY_MIN_MS
    + crypto.randomInt(0, SMM_ORDER_DELAY_MAX_MS - SMM_ORDER_DELAY_MIN_MS + 1);
}


function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

const SMM_PANEL_SETTING_KEY = 'smm_panel_config';
const DEFAULT_SMM_PANEL_CONFIG = {
  enabled: false,
  apiUrl: 'https://cheapestsmmpanels.com/api/v2',
  apiKey: '',
  viewsServiceId: '',
  viewsQuantity: 1000,
  viewsEnabled: true,
  reactionsServiceId: '',
  reactionsQuantity: 100,
  reactionsEnabled: true,
};

class SmmPanelService {
  async getSmmPanelConfig() {
    const [rows] = await db.pool.query(
      'SELECT setting_value FROM settings WHERE setting_key = ?',
      [SMM_PANEL_SETTING_KEY]
    );
    if (rows.length && rows[0].setting_value) {
      try {
        return { ...DEFAULT_SMM_PANEL_CONFIG, ...JSON.parse(rows[0].setting_value) };
      } catch (_) {
        return { ...DEFAULT_SMM_PANEL_CONFIG };
      }
    }
    return { ...DEFAULT_SMM_PANEL_CONFIG };
  }

  async saveSmmPanelConfig(config) {
    const merged = { ...DEFAULT_SMM_PANEL_CONFIG, ...(config || {}) };
    merged.viewsQuantity = Math.max(0, parseInt(merged.viewsQuantity, 10) || 0);
    merged.reactionsQuantity = Math.max(0, parseInt(merged.reactionsQuantity, 10) || 0);
    merged.enabled = Boolean(merged.enabled);
    merged.viewsEnabled = Boolean(merged.viewsEnabled);
    merged.reactionsEnabled = Boolean(merged.reactionsEnabled);
    await db.pool.query(
      `INSERT INTO settings (setting_key, setting_value, description)
       VALUES (?, ?, 'SMM panel API config for auto-ordering views/reactions on Telegram posts')
       ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
      [SMM_PANEL_SETTING_KEY, JSON.stringify(merged)]
    );
    return merged;
  }

  getDefaultSmmPanelConfig() {
    return { ...DEFAULT_SMM_PANEL_CONFIG };
  }

  getSmmPanelSchema() {
    return [
      { key: 'enabled', label: 'Enabled', type: 'boolean' },
      { key: 'apiUrl', label: 'API URL', placeholder: 'https://cheapestsmmpanels.com/api/v2' },
      { key: 'apiKey', label: 'API Key', placeholder: 'your-panel-api-key', secret: true },
      { key: 'viewsEnabled', label: 'Order Views', type: 'boolean' },
      { key: 'viewsServiceId', label: 'Views Service ID', placeholder: 'e.g. 1234' },
      { key: 'viewsQuantity', label: 'Views Quantity', type: 'number', placeholder: '1000' },
      { key: 'reactionsEnabled', label: 'Order Reactions', type: 'boolean' },
      { key: 'reactionsServiceId', label: 'Reactions Service ID', placeholder: 'e.g. 5678' },
      { key: 'reactionsQuantity', label: 'Reactions Quantity', type: 'number', placeholder: '100' },
    ];
  }

  async placeSmmOrder(cfg, { serviceId, quantity, link, kind, log }) {
    await sleep(randomSmmOrderDelayMs());
    const body = new URLSearchParams({
      key: cfg.apiKey,
      action: 'add',
      service: String(serviceId),
      link,
      quantity: String(quantity),
    });
    // Retry once on transient panel errors (429, 5xx, network blip). Cheap
    // SMM panels frequently drop a request under burst load.
    const maxAttempts = 2;
    let lastErr = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const res = await fetch(cfg.apiUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body,
          // Cap each attempt: without this the single SMM queue worker can
          // block for undici's ~5min default on an unresponsive panel,
          // leaving every other row stuck in 'pending'. Fail fast → the row
          // retries and the worker keeps draining the queue.
          signal: AbortSignal.timeout(SMM_REQUEST_TIMEOUT_MS),
        });
        const text = await res.text();
        let parsed;
        try { parsed = JSON.parse(text); } catch (_) { parsed = { raw: text }; }
        if (!res.ok || parsed.error) {
          const errMsg = `SMM ${kind} order failed: ${res.status} ${parsed.error || text}`;
          const transient = res.status === 429 || res.status >= 500;
          if (transient && attempt < maxAttempts) {
            await sleep(2000);
            continue;
          }
          throw new Error(errMsg);
        }
        log.info(`SMM ${kind} order placed: id=${parsed.order || '?'} qty=${quantity} link=${link}`);
        return { orderId: parsed.order || null, response: parsed };
      } catch (err) {
        lastErr = err;
        if (attempt < maxAttempts && !/SMM .* order failed:/.test(err.message)) {
          await sleep(2000);
          continue;
        }
        throw err;
      }
    }
    throw lastErr || new Error(`SMM ${kind} order failed after ${maxAttempts} attempts`);
  }

  async placeSmmOrdersForPost(postUrl, log, opts = {}) {
    if (!postUrl) {
      log.warn('SMM: Telegram send succeeded but no postUrl was derived — skipping orders (likely missing chat.username on a private channel)');
      return { skipped: true, reason: 'no_post_url', placed: 0 };
    }
    let cfg = await this.getSmmPanelConfig();
    // Webhook posts override the views/reactions enable flags + quantities,
    // reusing the global panel's API creds + service IDs. The webhook has its
    // own master switch (checked before enqueue), so it is not gated on the
    // global `enabled` flag.
    const ov = opts.configOverride || null;
    if (ov) {
      cfg = {
        ...cfg,
        enabled: true,
        viewsEnabled: !!ov.viewsEnabled,
        viewsQuantity: Math.max(0, parseInt(ov.viewsQuantity, 10) || 0),
        reactionsEnabled: !!ov.reactionsEnabled,
        reactionsQuantity: Math.max(0, parseInt(ov.reactionsQuantity, 10) || 0),
      };
    }
    if (!cfg.enabled) {
      log.info('SMM: disabled in settings — skipping orders');
      return { skipped: true, reason: 'disabled', placed: 0 };
    }
    if (!cfg.apiKey || !cfg.apiUrl) {
      log.warn('SMM: apiKey or apiUrl missing — skipping orders');
      return { skipped: true, reason: 'missing_credentials', placed: 0 };
    }

    log.info(`SMM: queueing orders for ${postUrl}`);
    const results = { skipped: false, placed: 0, views: null, reactions: null };
    if (cfg.viewsEnabled && cfg.viewsServiceId && cfg.viewsQuantity > 0) {
      try {
        results.views = await this.placeSmmOrder(cfg, {
          serviceId: cfg.viewsServiceId,
          quantity: cfg.viewsQuantity,
          link: postUrl,
          kind: 'views',
          log,
        });
        results.placed++;
      } catch (err) {
        log.error(err.message);
        results.views = { error: err.message };
      }
    } else {
      log.info('SMM: views order skipped (disabled or missing serviceId/quantity)');
    }
    if (cfg.reactionsEnabled && cfg.reactionsServiceId && cfg.reactionsQuantity > 0) {
      try {
        results.reactions = await this.placeSmmOrder(cfg, {
          serviceId: cfg.reactionsServiceId,
          quantity: cfg.reactionsQuantity,
          link: postUrl,
          kind: 'reactions',
          log,
        });
        results.placed++;
      } catch (err) {
        log.error(err.message);
        results.reactions = { error: err.message };
      }
    } else {
      log.info('SMM: reactions order skipped (disabled or missing serviceId/quantity)');
    }
    return results;
  }
}

module.exports = SmmPanelService;
