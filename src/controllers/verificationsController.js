const { sendResponse, schemas, z } = require('@zafabit/service-kit');
const upstream = require('../utils/upstream');
const { relay } = require('../utils/relay');

// Maid verification queue (Maid Partners page). Maid service owns the data;
// this adds each maid's name from identity-profiles for the panel.

// state: 'all' (default), 'awaiting' (not yet reviewed) or 'rejected'.
const pendingQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  state: schemas.oneOf(['all', 'awaiting', 'rejected'], 'State').default('all'),
});

const verificationParamSchema = z.object({
  id: schemas.uuid,
});

const approveVerificationSchema = z.object({
  isIdentityVerified: z.boolean(),
  activeStatus: schemas.oneOf(['active', 'inactive', 'on-hold'], 'Status'),
  documentStatus: z
    .array(
      z.object({
        id: schemas.uuid,
        status: schemas.oneOf(['verified', 'rejected'], 'Document status'),
      }),
    )
    .default([]),
  // Why the maid is rejected; the maid service keeps it only when
  // isIdentityVerified is false.
  rejectionReason: z.string().trim().min(3).max(500).optional(),
});

const nameOf = (profile) => {
  if (!profile) return null;
  return profile.name || [profile.firstName, profile.lastName].filter(Boolean).join(' ') || null;
};

const listPending = async (req, res, next) => {
  try {
    const result = await upstream.maid.get('/internal/verifications/pending', req.validated);
    if (!result.ok) return relay(res, result);

    const { maids = [], total = 0, page = 1, limit = 20 } = result.data || {};
    let profiles = {};
    if (maids.length) {
      const named = await upstream.identity.post('/internal/admin/profiles/batch', {
        userIds: maids.map((m) => m.userId),
      });
      profiles = named.ok && named.data ? named.data.profiles || {} : {};
    }

    return sendResponse(res, 200, 'Pending maid verifications.', {
      maids: maids.map((m) => ({
        ...m,
        user: { _id: m.userId, name: nameOf(profiles[m.userId]) },
      })),
      total,
      page,
      limit,
    });
  } catch (error) {
    return next(error);
  }
};

// The approving admin's name, from identity-profiles (kept with the decision).
const adminName = async (adminId) => {
  const named = await upstream.identity.post('/internal/admin/profiles/batch', { userIds: [adminId] });
  const profile = named.ok && named.data ? (named.data.profiles || {})[adminId] : null;
  return nameOf(profile) || 'Admin';
};

const approveVerification = async (req, res, next) => {
  try {
    const reviewedByName = await adminName(req.admin.id);
    return relay(
      res,
      await upstream.maid.patch(`/internal/verifications/${req.params.id}/approve`, {
        ...req.validated,
        reviewedByUserId: req.admin.id,
        reviewedByName,
      }),
    );
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  pendingQuerySchema,
  verificationParamSchema,
  approveVerificationSchema,
  listPending,
  approveVerification,
};
