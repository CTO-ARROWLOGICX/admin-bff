process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_jwt_secret';
process.env.INTERNAL_API_KEY = 'test_internal_key';

jest.mock('../src/utils/upstream', () => {
  const actual = jest.requireActual('../src/utils/upstream');
  return {
    ...actual,
    auth: { get: jest.fn() },
    identity: { post: jest.fn().mockResolvedValue({ ok: true, data: { profiles: {} } }) },
  };
});

const http = require('http');
const request = require('supertest');
const { generateToken } = require('@zafabit/service-kit');
const upstream = require('../src/utils/upstream');
const app = require('../src/app');

const incident = { _id: 'i1', incidentId: 'SOS-1', userId: null, userRole: 'maid', status: 'active' };

test('the internal SOS push needs the internal key', async () => {
  await request(app).post('/internal/events/sos').send({ incident }).expect(404);
  const res = await request(app)
    .post('/internal/events/sos')
    .set('x-internal-key', 'test_internal_key')
    .send({ incident })
    .expect(202);
  expect(res.body.data).toEqual({ delivered: 0 });
});

test('the SOS stream needs a signed-in Super or Support admin', async () => {
  await request(app).get('/events/sos').expect(401);

  upstream.auth.get.mockResolvedValue({ ok: true, data: { id: 'a1', role: 'admin', adminRole: 'finance_admin' } });
  await request(app)
    .get('/events/sos')
    .set('authorization', `Bearer ${generateToken('a1', 'admin')}`)
    .expect(403);
});

test('a Support admin gets the live stream and the pushed SOS', async () => {
  upstream.auth.get.mockResolvedValue({ ok: true, data: { id: 'a2', role: 'admin', adminRole: 'support_admin' } });
  const server = app.listen(0);
  const { port } = server.address();
  const token = generateToken('a2', 'admin');

  const text = await new Promise((resolve, reject) => {
    const req = http.get(
      { port, path: '/events/sos', headers: { authorization: `Bearer ${token}` } },
      (res) => {
        expect(res.statusCode).toBe(200);
        expect(res.headers['content-type']).toMatch(/text\/event-stream/);
        let body = '';
        res.on('data', async (chunk) => {
          body += chunk;
          if (body.includes('event: ready') && !body.includes('event: sos')) {
            await request(app)
              .post('/internal/events/sos')
              .set('x-internal-key', 'test_internal_key')
              .send({ incident })
              .expect(202);
          }
          if (body.includes('event: sos')) {
            req.destroy();
            resolve(body);
          }
        });
      },
    );
    req.on('error', reject);
  });
  server.close();
  expect(text).toMatch(/event: sos\ndata: .*"incidentId":"SOS-1"/);
});
