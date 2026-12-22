const http = require('http');

// Real upstream client against a stand-in server, so the headers that leave
// admin-bff are what is checked.
let server;
let seen;
let app;
let token;
const ADMIN = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const NOTE = '11111111-2222-4333-8444-555555555555';
let role = 'finance_admin';
const request = require('supertest');

beforeAll(async () => {
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const reply = (status, data) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ success: status < 400, message: 'ok', data }));
      };
      if (req.url.startsWith('/internal/users/')) {
        return reply(200, { id: ADMIN, role: 'admin', adminRole: role, isBlocked: false });
      }
      seen.push({ method: req.method, url: req.url, auth: req.headers.authorization, body });
      return reply(200, { notifications: [{ _id: NOTE }], unreadCount: 1 });
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  process.env.AUTH_SERVICE_URL = url;
  process.env.NOTIFICATIONS_SERVICE_URL = url;
  process.env.SERVICE_CATALOGUE_SERVICE_URL = url;
  app = require('../src/app');
  token = `Bearer ${require('@zafabit/service-kit').generateToken(ADMIN, 'admin')}`;
});
afterAll(() => new Promise((r) => server.close(r)));
beforeEach(() => {
  seen = [];
});

describe('/notifications', () => {
  it("relays the admin's own inbox, passing their token on", async () => {
    const res = await request(app).get('/notifications?limit=10').set('authorization', token);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ notifications: [{ _id: NOTE }], unreadCount: 1 });
    expect(seen).toEqual([expect.objectContaining({ method: 'GET', url: '/notifications?limit=10', auth: token })]);
  });

  it('marks one and all as read', async () => {
    await request(app).patch(`/notifications/${NOTE}/read`).set('authorization', token).send({}).expect(200);
    await request(app).patch('/notifications/read-all').set('authorization', token).send({}).expect(200);
    expect(seen.map((s) => s.url)).toEqual([`/notifications/${NOTE}/read`, '/notifications/read-all']);
  });

  it('refuses a missing sign-in and a junk id without calling on', async () => {
    await request(app).get('/notifications').expect(401);
    await request(app).patch('/notifications/junk/read').set('authorization', token).send({}).expect(400);
    expect(seen).toEqual([]);
  });
});

describe('/shared/featured-services', () => {
  const base = '/shared/featured-services';

  it('relays list, add (multipart, as the panel sends it) and remove, without the token', async () => {
    await request(app).get(`${base}?all=true`).set('authorization', token).expect(200);
    await request(app).post(base).set('authorization', token).field('serviceId', NOTE).field('order', '0').expect(200);
    await request(app).delete(`${base}/${NOTE}`).set('authorization', token).expect(200);
    expect(seen.map((s) => `${s.method} ${s.url}`)).toEqual([
      'GET /internal/admin/featured-services?all=true',
      'POST /internal/admin/featured-services',
      `DELETE /internal/admin/featured-services/${NOTE}`,
    ]);
    expect(seen[1].body).toContain(NOTE);
    expect(seen.every((s) => s.auth === undefined)).toBe(true);
  });
});
