const { EventEmitter } = require('events');

jest.mock('../src/utils/upstream', () => ({
  support: { get: jest.fn(), patch: jest.fn() },
  identity: { post: jest.fn() },
}));

const upstream = require('../src/utils/upstream');
const incidents = require('../src/controllers/incidentsController');
const sosStream = require('../src/realtime/sosStream');

const USER = '5b4fbb1e-7d0c-4a5e-9c4d-1f2e3a4b5c6d';

// A response that records what the stream writes.
const streamRes = () => {
  const res = new EventEmitter();
  res.chunks = [];
  res.status = jest.fn(() => res);
  res.set = jest.fn(() => res);
  res.flushHeaders = jest.fn();
  res.write = jest.fn((text) => res.chunks.push(text));
  res.end = jest.fn(() => res.emit('close'));
  return res;
};

const jsonRes = () => {
  const res = {};
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  return res;
};

const incident = {
  _id: 'i1',
  incidentId: 'SOS-ABC-1234',
  userId: USER,
  userRole: 'maid',
  type: 'sos',
  location: '9.98,76.29',
  lastLocation: 'GPS at the press',
  description: 'SOS pressed',
  priority: 'critical',
  status: 'active',
  reporterPhone: '+919800000000',
  resolvedByUserId: null,
  createdAt: '2026-12-22T10:00:00.000Z',
};

const openStream = () => {
  const req = new EventEmitter();
  req.admin = { id: 'admin-1' };
  const res = streamRes();
  incidents.streamSos(req, res);
  return { req, res };
};

beforeEach(() => jest.clearAllMocks());

test('the stream opens as Server-Sent Events and says it is ready', () => {
  const { req, res } = openStream();
  expect(res.status).toHaveBeenCalledWith(200);
  expect(res.set).toHaveBeenCalledWith(
    expect.objectContaining({ 'content-type': 'text/event-stream; charset=utf-8' }),
  );
  expect(res.flushHeaders).toHaveBeenCalled();
  expect(res.chunks[0]).toMatch(/^event: ready\ndata: /);
  req.emit('close');
  expect(sosStream.clientCount()).toBe(0);
});

test('a new SOS reaches every open stream, with the name and panel shape', async () => {
  const a = openStream();
  const b = openStream();
  upstream.identity.post.mockResolvedValue({
    ok: true,
    data: { profiles: { [USER]: { firstName: 'Priya', lastName: 'Nair' } } },
  });

  const res = jsonRes();
  await incidents.pushSos({ validated: { incident } }, res, jest.fn());

  expect(res.status).toHaveBeenCalledWith(202);
  expect(res.json.mock.calls[0][0].data).toEqual({ delivered: 2 });
  for (const { res: stream } of [a, b]) {
    const last = stream.chunks[stream.chunks.length - 1];
    expect(last).toMatch(/^event: sos\n/);
    const data = JSON.parse(last.split('data: ')[1]);
    expect(data).toMatchObject({
      incidentId: 'SOS-ABC-1234',
      user: 'Priya Nair',
      userRole: 'maid',
      location: '9.98, 76.29',
      reporterPhone: '+919800000000',
      status: 'active',
    });
  }
  a.req.emit('close');
  b.req.emit('close');
});

test('the alert still goes out when the name lookup fails', async () => {
  const a = openStream();
  upstream.identity.post.mockRejectedValue(new Error('identity down'));

  const res = jsonRes();
  await incidents.pushSos({ validated: { incident } }, res, jest.fn());

  expect(res.status).toHaveBeenCalledWith(202);
  const data = JSON.parse(a.res.chunks[a.res.chunks.length - 1].split('data: ')[1]);
  expect(data.user).toBe('Unknown');
  a.req.emit('close');
});

test('the event body must carry an incident', () => {
  expect(incidents.sosEventSchema.safeParse({}).success).toBe(false);
  expect(incidents.sosEventSchema.safeParse({ incident }).success).toBe(true);
});

test('the stream ends itself after its time limit and pings while open', () => {
  jest.useFakeTimers();
  const req = new EventEmitter();
  const res = streamRes();
  sosStream.subscribe(req, res, { heartbeatMs: 1000, maxStreamMs: 5000 });
  jest.advanceTimersByTime(1000);
  expect(res.chunks).toContain(': ping\n\n');
  jest.advanceTimersByTime(4000);
  expect(res.end).toHaveBeenCalled();
  expect(sosStream.clientCount()).toBe(0);
  jest.useRealTimers();
});
