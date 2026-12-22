const { z, schemas } = require('@zafabit/service-kit');
const upstream = require('../utils/upstream');
const { relay } = require('../utils/relay');

// /admin/notifications — the panel's bell. The notifications service keeps
// everyone's inbox and works out whose it is from the token, so the admin's own
// token is passed on and they only ever see and change their own.
const forwardTo = (pathOf) => async (req, res, next) => {
  try {
    return relay(res, await upstream.notifications.forward(pathOf(req), req, { asCaller: true }));
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  notificationIdSchema: z.object({ id: schemas.uuid }),
  list: forwardTo(() => '/notifications'),
  markAllRead: forwardTo(() => '/notifications/read-all'),
  markRead: forwardTo((req) => `/notifications/${req.params.id}/read`),
};
