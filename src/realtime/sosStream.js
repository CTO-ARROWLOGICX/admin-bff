const { createLogger } = require('@zafabit/service-kit');

// Live SOS alerts for the admin panel, as a Server-Sent Events stream.
//
// The panel keeps one `GET /events/sos` open; support-trust tells us about a
// new SOS (POST /internal/events/sos) and we write it to every open stream.
// One admin-bff process holds the streams, so this is in memory. Run a second
// replica and it needs a shared bus (Redis pub/sub) in front of `broadcast`.
//
// The stream is a nudge, not the record: the panel still loads the incident
// list, so an alert missed while a stream was reconnecting shows up there.

const log = createLogger('admin-bff:sos-stream');

const HEARTBEAT_MS = 25_000; // keeps proxies from closing an idle stream
// Streams end on their own so an admin who was blocked or lost the Support
// role is checked again when the panel reconnects.
const MAX_STREAM_MS = 15 * 60_000;

const clients = new Set();

const frame = (event, data) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

const subscribe = (req, res, { heartbeatMs = HEARTBEAT_MS, maxStreamMs = MAX_STREAM_MS } = {}) => {
  res.status(200);
  res.set({
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  });
  res.flushHeaders();
  res.write(frame('ready', { at: new Date().toISOString() }));

  const client = { res, adminId: req.admin && req.admin.id };
  clients.add(client);

  const beat = setInterval(() => res.write(': ping\n\n'), heartbeatMs);
  const limit = setTimeout(() => res.end(), maxStreamMs);
  const close = () => {
    clearInterval(beat);
    clearTimeout(limit);
    clients.delete(client);
  };
  req.on('close', close);
  res.on('close', close);
};

// Sends to every open stream; returns how many got it.
const broadcast = (event, data) => {
  const text = frame(event, data);
  let sent = 0;
  for (const { res } of clients) {
    try {
      res.write(text);
      sent += 1;
    } catch (err) {
      log.warn({ err: err && err.message }, 'could not write to an SOS stream');
    }
  }
  return sent;
};

const clientCount = () => clients.size;

module.exports = { subscribe, broadcast, clientCount, frame };
