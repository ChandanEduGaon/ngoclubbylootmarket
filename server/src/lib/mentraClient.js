'use strict';

// Loot → Mentra deposit bridge client.
//
// When the "Razorpay" master switch is ON, a user deposit is forwarded to Mentra, which
// creates a Razorpay payment LINK and returns its hosted short URL (opened in a new tab).
// Mentra later POSTs a signed success/failure callback back to us.
//
// Both services run on the same host, so we talk to Mentra over localhost. Auth is a shared
// secret (MENTRA_BRIDGE_SECRET here == LOOT_BRIDGE_SECRET on Mentra):
//   - outbound: `x-loot-key` header on the create-link call.
//   - inbound:  Mentra signs its callback with HMAC-SHA256(body, secret); we verify it.

const crypto = require('crypto');

const MENTRA_API_URL = process.env.MENTRA_API_URL || 'http://127.0.0.1:4000';
const BRIDGE_SECRET = process.env.MENTRA_BRIDGE_SECRET || '';
// Public base of the Loot app, used to build the Razorpay return URL (browser redirect
// after paying) and the server-to-server callback URL Mentra posts results to.
const PUBLIC_URL = (process.env.PUBLIC_URL || `https://${process.env.APP_DOMAIN || 'localhost'}`).replace(/\/$/, '');
// Where Mentra reaches us back. Localhost by default (same host); override if needed.
const CALLBACK_BASE = (process.env.LOOT_CALLBACK_BASE || 'http://127.0.0.1:5000').replace(/\/$/, '');

function bridgeConfigured() {
  return Boolean(BRIDGE_SECRET);
}

// Create a Razorpay payment link via Mentra for a Loot deposit order.
// Returns { mentraOrderId, payUrl, paymentLinkId }. Throws on failure.
async function createDepositLink({ lootOrderId, amountPaise, currency, customer }) {
  if (!bridgeConfigured()) {
    const err = new Error('Deposit bridge not configured');
    err.code = 'BRIDGE_NOT_CONFIGURED';
    throw err;
  }

  const body = JSON.stringify({
    lootOrderId: String(lootOrderId),
    amountPaise,
    currency: currency || 'INR',
    callbackUrl: `${CALLBACK_BASE}/api/payments/mentra/callback`,
    returnUrl: `${PUBLIC_URL}/wallet?tab=history&deposit=${encodeURIComponent(lootOrderId)}`,
    ...(customer && customer.name ? { name: customer.name } : {}),
    ...(customer && customer.email ? { email: customer.email } : {}),
    ...(customer && customer.phone ? { phone: customer.phone } : {}),
  });

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  let res;
  try {
    res = await fetch(`${MENTRA_API_URL}/api/v1/payments/loot/create-link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-loot-key': BRIDGE_SECRET },
      body,
      signal: ctrl.signal,
    });
  } finally {
    clearTimeout(timer);
  }

  const json = await res.json().catch(() => null);
  if (!res.ok || !json || !json.data || !json.data.payUrl) {
    const message = (json && json.error && json.error.message) || `Mentra returned ${res.status}`;
    const err = new Error(message);
    err.code = 'MENTRA_ERROR';
    err.httpStatus = res.status;
    throw err;
  }
  return json.data; // { mentraOrderId, payUrl, paymentLinkId }
}

// Create a Razorpay ORDER via Mentra for in-page Standard Checkout (the modal opens inside
// Loot — no hosted-link redirect). Returns { mentraOrderId, razorpayOrderId, keyId, amount,
// currency }. Throws on failure.
async function createDepositOrder({ lootOrderId, amountPaise, currency, customer }) {
  if (!bridgeConfigured()) {
    const err = new Error('Deposit bridge not configured');
    err.code = 'BRIDGE_NOT_CONFIGURED';
    throw err;
  }

  const body = JSON.stringify({
    lootOrderId: String(lootOrderId),
    amountPaise,
    currency: currency || 'INR',
    callbackUrl: `${CALLBACK_BASE}/api/payments/mentra/callback`,
    ...(customer && customer.name ? { name: customer.name } : {}),
    ...(customer && customer.email ? { email: customer.email } : {}),
    ...(customer && customer.phone ? { phone: customer.phone } : {}),
  });

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  let res;
  try {
    res = await fetch(`${MENTRA_API_URL}/api/v1/payments/loot/create-order`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-loot-key': BRIDGE_SECRET },
      body,
      signal: ctrl.signal,
    });
  } finally {
    clearTimeout(timer);
  }

  const json = await res.json().catch(() => null);
  if (!res.ok || !json || !json.data || !json.data.razorpayOrderId) {
    const message = (json && json.error && json.error.message) || `Mentra returned ${res.status}`;
    const err = new Error(message);
    err.code = 'MENTRA_ERROR';
    err.httpStatus = res.status;
    throw err;
  }
  return json.data; // { mentraOrderId, razorpayOrderId, keyId, amount, currency }
}

// Verify the HMAC signature on an inbound Mentra callback. `rawBody` is the exact bytes
// of the request body (Buffer or string); `signature` is the `x-mentra-signature` header.
function verifyCallbackSignature(rawBody, signature) {
  if (!bridgeConfigured() || !signature) return false;
  const raw = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody || '');
  const expected = crypto.createHmac('sha256', BRIDGE_SECRET).update(raw).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(String(signature));
  if (a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(a, b);
  } catch (_) {
    return false;
  }
}

module.exports = {
  bridgeConfigured,
  createDepositLink,
  createDepositOrder,
  verifyCallbackSignature,
  MENTRA_API_URL,
};
