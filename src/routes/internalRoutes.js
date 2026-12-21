const express = require('express');
const { validate } = require('@zafabit/service-kit');
const { internalAuth } = require('../middleware/internalAuth');
const incidents = require('../controllers/incidentsController');

// Service-to-service only. The gateway never routes /internal.
const router = express.Router();
router.use(internalAuth);

// support-trust: a new SOS was pressed — alert the open panels.
router.post('/events/sos', validate(incidents.sosEventSchema), incidents.pushSos);

module.exports = router;
