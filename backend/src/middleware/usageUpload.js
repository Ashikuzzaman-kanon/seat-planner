const express = require("express");
const settings = require("../services/settingService");
const { refusal, CODES } = require("../services/usageService");
const { createLimiter } = require("../utils/rateLimiter");

/**
 * What an app's usage upload goes through before it is looked at
 * (POST /subscriptions/usage).
 *
 * Its body is read here, not by the app-wide reader in app.js, which skips
 * this path: an upload may be up to `usage.max_bytes` (256 KB by default)
 * where the rest of the API takes 100 KB, and it may come zipped (gzip). The
 * limit counts the bytes once unzipped, so a small zipped upload cannot
 * become a huge one.
 */

/**
 * A ceiling per internet address, before anything is read: far above what
 * apps send (one upload a minute each, an office of them behind one address),
 * so it only ever stops a flood.
 */
const PER_ADDRESS_PER_MINUTE = 300;
const limiter = createLimiter();
const addressOf = (req) => String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || req.ip;

function perAddress(req, _res, next) {
  const hit = limiter.hit(addressOf(req), PER_ADDRESS_PER_MINUTE, 60_000);
  next(hit.ok ? undefined : refusal(429, CODES.RATE, "Too many uploads. Wait, then send again.", hit.retryAfterSeconds));
}

/** body-parser's own failures, as the answers the app acts on. */
function translate(err) {
  if (err.type === "entity.too.large") {
    return refusal(413, CODES.TOO_LARGE, `The upload is over ${err.limit} bytes. Send fewer events at a time.`);
  }
  if (["entity.parse.failed", "encoding.unsupported", "charset.unsupported"].includes(err.type)) {
    return refusal(400, CODES.ENVELOPE, "The upload is not JSON that can be read.");
  }
  return err;
}

// One reader per size limit, made when the setting first asks for it.
const readers = new Map();
function readBody(req, res, next) {
  const limit = settings.get("usage.max_bytes");
  if (!readers.has(limit)) readers.set(limit, express.json({ limit, inflate: true }));
  readers.get(limit)(req, res, (err) => next(err ? translate(err) : undefined));
}

module.exports = { PER_ADDRESS_PER_MINUTE, perAddress, readBody };
