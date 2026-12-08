/**
 * HTTP routes for audio-visual recordings and their transcription and translation, mounted at /api/v1/recordings.
 *
 * Reading needs one of the audio-visual permissions ("av.manage", "av.transcribe", "av.translate", "av.review").
 *
 * - GET /, POST /: the recordings (by stage, the user's own work or the review queue), and registering one
 *   ("av.manage").
 * - GET /backlog: recordings and hours at each stage, and each person's work in hand.
 * - GET /people: who can be assigned to transcribe and to translate ("av.manage").
 * - GET /:id, PATCH /:id ("av.manage"): one recording with its segments and what the user may do.
 * - POST /:id/media ("av.manage"), GET /:id/media: the video or sound file, streamed with byte ranges for the player.
 * - PUT /:id/assignment ("av.manage"): the transcriber and translator.
 * - POST /:id/segments, PATCH /:id/segments/:segmentId, DELETE /:id/segments/:segmentId: the segments.
 * - GET /:id/segments/:segmentId/revisions: every change and decision.
 * - POST /:id/submit: submit the transcription or translation for review.
 * - POST /:id/review, POST /:id/review/approve-remaining ("av.review"): decide on submitted segments.
 * - GET /:id/transcript: download as text or subtitles.
 *
 * @author Kwasi Adabo Boakye
 */

import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requirePermission, requireAnyPermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { idParams, uuid, optionalText, isoDate } from '../../validators/common.js';
import { paginationSchema } from '../../utils/pagination.js';
import { badRequest, notFound } from '../../utils/errors.js';
import { env } from '../../config/env.js';
import { RECORDING_STATUSES, LAYERS } from '../../database/models/audiovisual.js';
import { ACCESS_LEVELS } from '../../database/models/library.js';
import { diskUpload, cleanupFiles } from '../../services/upload.service.js';
import { sendObject, contentDisposition } from '../../services/fileDelivery.js';
import { audit } from '../../services/audit.service.js';
import * as svc from './audiovisual.service.js';

const router = Router();
router.use(authenticate);

const READ = requireAnyPermission('av.manage', 'av.transcribe', 'av.translate', 'av.review');
const MANAGE = requirePermission('av.manage');
const segParams = z.object({ id: uuid, segmentId: uuid });
const ms = z.coerce
  .number()
  .int()
  .min(0)
  .max(100 * 3600 * 1000);
const optionalId = uuid
  .optional()
  .nullable()
  .or(z.literal('').transform(() => null));

const detailFields = {
  recordedOn: isoDate,
  event: optionalText(500),
  parties: optionalText(1000),
  place: optionalText(255),
  language: optionalText(100),
  durationSeconds: z.coerce
    .number()
    .int()
    .min(0)
    .max(100 * 3600)
    .optional()
    .nullable(),
  notes: optionalText(2000),
};

/**
 * @openapi
 * /recordings:
 *   get: { tags: [Recordings], summary: "The recordings, by stage, own work (queue=mine) or review queue (queue=review)", responses: { 200: { description: Paged } } }
 *   post: { tags: [Recordings], summary: Register a recording as a record, or attach one to an existing record (av.manage), responses: { 201: { description: Recording } } }
 */
router.get(
  '/',
  READ,
  validate({
    query: paginationSchema.extend({
      status: z.enum(RECORDING_STATUSES).optional(),
      queue: z.enum(['mine', 'review']).optional(),
    }),
  }),
  async (req, res) => {
    const result = await svc.listRecordings(req.query, req.user);
    res.json({
      data: result.rows,
      meta: {
        page: req.query.page,
        pageSize: req.query.pageSize,
        total: result.count,
        totalPages: Math.ceil(result.count / req.query.pageSize),
        statusCounts: result.statusCounts,
      },
    });
  },
);

router.post(
  '/',
  MANAGE,
  requirePermission('items.create'),
  validate({
    body: z
      .object({
        itemId: uuid.optional(),
        title: optionalText(1000),
        unitId: optionalId,
        classId: optionalId,
        archivalReference: optionalText(60),
        accessLevel: z.enum(ACCESS_LEVELS).optional(),
        ...detailFields,
      })
      .strict()
      .refine((v) => v.itemId || v.title, { message: 'Give the recording a title', path: ['title'] }),
  }),
  async (req, res) => {
    const r = await svc.createRecording(req.body, req.user);
    res.status(201).json({ data: await svc.getRecording(r.id, req.user) });
  },
);

router.get('/backlog', READ, async (req, res) => {
  res.json({ data: await svc.backlog() });
});

router.get('/people', MANAGE, async (req, res) => {
  const [transcribers, translators] = await Promise.all([
    svc.staffWith('av.transcribe'),
    svc.staffWith('av.translate'),
  ]);
  res.json({ data: { transcribers, translators } });
});

/**
 * @openapi
 * /recordings/{id}:
 *   get: { tags: [Recordings], summary: One recording with its segments and the actions open to the user, responses: { 200: { description: Recording } } }
 *   patch: { tags: [Recordings], summary: Change a recording's details (av.manage), responses: { 200: { description: Recording } } }
 */
router.get('/:id', READ, validate({ params: idParams }), async (req, res) => {
  res.json({ data: await svc.getRecording(req.params.id, req.user) });
});

router.patch(
  '/:id',
  MANAGE,
  validate({
    params: idParams,
    body: z
      .object({
        ...Object.fromEntries(Object.entries(detailFields).map(([k, v]) => [k, v.optional()])),
        version: z.number().int().min(0).optional(),
      })
      .strict(),
  }),
  async (req, res) => {
    await svc.updateRecording(req.params.id, req.body);
    res.json({ data: await svc.getRecording(req.params.id, req.user) });
  },
);

/**
 * @openapi
 * /recordings/{id}/media:
 *   post: { tags: [Recordings], summary: Add or replace the video or sound file (av.manage), responses: { 200: { description: Recording } } }
 *   get: { tags: [Recordings], summary: Play or download the file (byte ranges supported), responses: { 200: { description: Media } } }
 */
router.post('/:id/media', MANAGE, diskUpload(env.AV_MAX_UPLOAD_MB).single('file'), async (req, res) => {
  try {
    const params = idParams.safeParse(req.params);
    if (!params.success) throw notFound('Recording');
    if (!req.file) throw badRequest('Choose the video or sound file');
    const duration = Number(req.body.durationSeconds);
    await svc.attachMedia(
      req.params.id,
      req.file,
      { durationSeconds: Number.isFinite(duration) && duration > 0 && duration < 360000 ? duration : undefined },
      req.user,
    );
    res.json({ data: await svc.getRecording(req.params.id, req.user) });
  } finally {
    await cleanupFiles(req.file ? [req.file] : []);
  }
});

router.get(
  '/:id/media',
  READ,
  validate({ params: idParams, query: z.object({ download: z.enum(['1']).optional() }) }),
  async (req, res) => {
    const object = await svc.media(req.params.id);
    // Playing streams many range requests; only whole downloads are recorded.
    if (req.query.download)
      await audit({ action: 'recording.media_downloaded', resourceType: 'Recording', resourceId: req.params.id });
    await sendObject(req, res, object, { download: Boolean(req.query.download), cache: 'private, no-store' });
  },
);

router.put(
  '/:id/assignment',
  MANAGE,
  validate({
    params: idParams,
    body: z.object({ transcriberId: optionalId, translatorId: optionalId }).strict(),
  }),
  async (req, res) => {
    await svc.assign(req.params.id, req.body, req.user);
    res.json({ data: await svc.getRecording(req.params.id, req.user) });
  },
);

/**
 * @openapi
 * /recordings/{id}/segments:
 *   post: { tags: [Recordings], summary: Add a segment while transcribing (the transcriber), responses: { 201: { description: Segment } } }
 */
router.post(
  '/:id/segments',
  READ,
  validate({
    params: idParams,
    body: z.object({ startMs: ms, endMs: ms, speaker: optionalText(255), twiText: optionalText(20000) }).strict(),
  }),
  async (req, res) => {
    res.status(201).json({ data: await svc.addSegment(req.params.id, req.body, req.user) });
  },
);

router.patch(
  '/:id/segments/:segmentId',
  READ,
  validate({
    params: segParams,
    body: z
      .object({
        version: z.number().int().min(0),
        layer: z.enum(LAYERS),
        text: optionalText(20000),
        speaker: optionalText(255),
        startMs: ms.optional(),
        endMs: ms.optional(),
      })
      .strict(),
  }),
  async (req, res) => {
    res.json({ data: await svc.updateSegment(req.params.id, req.params.segmentId, req.body, req.user) });
  },
);

router.delete('/:id/segments/:segmentId', READ, validate({ params: segParams }), async (req, res) => {
  await svc.deleteSegment(req.params.id, req.params.segmentId, req.user);
  res.status(204).end();
});

router.get('/:id/segments/:segmentId/revisions', READ, validate({ params: segParams }), async (req, res) => {
  res.json({ data: await svc.revisions(req.params.id, req.params.segmentId) });
});

/**
 * @openapi
 * /recordings/{id}/submit:
 *   post: { tags: [Recordings], summary: Submit the transcription or translation for review, responses: { 200: { description: Recording } } }
 * /recordings/{id}/review:
 *   post: { tags: [Recordings], summary: Approve or return submitted segments (av.review), responses: { 200: { description: Recording } } }
 */
router.post('/:id/submit', READ, validate({ params: idParams }), async (req, res) => {
  await svc.submit(req.params.id, req.user);
  res.json({ data: await svc.getRecording(req.params.id, req.user) });
});

router.post(
  '/:id/review',
  requirePermission('av.review'),
  validate({
    params: idParams,
    body: z
      .object({
        decisions: z
          .array(
            z.object({ segmentId: uuid, decision: z.enum(['approve', 'return']), note: optionalText(2000) }).strict(),
          )
          .min(1)
          .max(5000),
      })
      .strict(),
  }),
  async (req, res) => {
    const result = await svc.review(req.params.id, req.body, req.user);
    res.json({ data: await svc.getRecording(req.params.id, req.user), meta: result });
  },
);

router.post(
  '/:id/review/approve-remaining',
  requirePermission('av.review'),
  validate({ params: idParams }),
  async (req, res) => {
    const result = await svc.approveRemaining(req.params.id, req.user);
    res.json({ data: await svc.getRecording(req.params.id, req.user), meta: result });
  },
);

router.get(
  '/:id/transcript',
  READ,
  validate({
    params: idParams,
    query: z.object({
      layer: z.enum(['twi', 'english', 'both']).default('both'),
      format: z.enum(['txt', 'srt']).default('txt'),
    }),
  }),
  async (req, res) => {
    const { body, filename } = await svc.transcript(req.params.id, req.query);
    await audit({
      action: 'recording.transcript_downloaded',
      resourceType: 'Recording',
      resourceId: req.params.id,
      metadata: req.query,
    });
    res.set({
      'Content-Type': `${req.query.format === 'srt' ? 'application/x-subrip' : 'text/plain'}; charset=utf-8`,
      'Content-Disposition': contentDisposition(filename, true),
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    });
    res.send(`\uFEFF${body}`);
  },
);

export default router;
