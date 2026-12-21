const crypto = require('crypto');
const { sendError } = require('@zafabit/service-kit');
const { env } = require('../config/env');

// Guards /internal/* (service-to-service only). The gateway never proxies
// /internal; the caller must present the shared key in `x-internal-key`.
const safeEqual = (a, b) => {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
};

const internalAuth = (req, res, next) => {
  const provided = req.headers['x-internal-key'];
  if (!env.INTERNAL_API_KEY || !provided || !safeEqual(provided, env.INTERNAL_API_KEY)) {
    return sendError(res, 404, "We couldn't find what you were looking for.", 'NOT_FOUND');
  }
  return next();
};

module.exports = { internalAuth };
