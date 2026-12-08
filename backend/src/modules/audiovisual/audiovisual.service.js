/**
 * Audio-visual recordings: transcribing the recorded cases in Twi and translating them into English, segment by
 * segment, with review.
 *
 * A recording is a record in the catalogue (of the kind "recording") with its video or sound file. The person managing
 * the work assigns a transcriber and a translator. The transcriber divides the recording into segments (a start and
 * end time, the speaker and the Twi text) and submits the transcription; a reviewer approves each segment or returns
 * it with a note. When every segment has been decided, the recording goes back to the transcriber if any were
 * returned, otherwise on to translation, where the translator puts each approved Twi segment into English and the
 * same review follows. Nobody reviews their own transcription or translation. Every change and every decision is kept
 * as a revision, and the finished transcript can be downloaded as text or as subtitles.
 *
 * @author Kwasi Adabo Boakye
 */

import fs from 'node:fs';
import { Op } from 'sequelize';
import { models, sequelize } from '../../database/models/index.js';
import { env } from '../../config/env.js';
import { AppError, badRequest, conflict, forbidden, notFound, validationError } from '../../utils/errors.js';
import { audit, diff } from '../../services/audit.service.js';
import { notifyPermissionHolders, notifyUsers } from '../../services/notification.service.js';
import { detectType, sha256File } from '../../services/upload.service.js';
import { storage, buildKey } from '../../services/storage/index.js';
import { scanFile } from '../../integrations/clamav.js';
import { containsPattern } from '../../utils/search.js';
import { pageParams } from '../../utils/pagination.js';
import { recordingWorkflow, textWorkflow, LAYER_STAGES } from '../../workflows/audiovisual.workflow.js';
import { registerItem } from '../items/items.service.js';

// Formats browsers play directly, and others that are kept but must be downloaded to be played.
export const PLAYABLE_MEDIA = [
  'video/mp4',
  'video/webm',
  'audio/mpeg',
  'audio/mp4',
  'audio/x-m4a',
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
  'audio/ogg',
  'audio/webm',
  'video/ogg',
];
export const MEDIA_TYPES = [...PLAYABLE_MEDIA, 'video/quicktime', 'video/x-msvideo', 'video/x-matroska', 'video/3gpp'];

const users = (...keys) => keys.map((as) => ({ model: models.User, as, attributes: ['id', 'fullName'] }));
const itemAttrs = ['id', 'referenceCode', 'archivalReference', 'title', 'status', 'accessLevel', 'unitId'];
const can = (user, perm) => user.permissions.has(perm);
const textOf = (layer) => (layer === 'twi' ? 'twiText' : 'englishText');
const statusOf = (layer) => (layer === 'twi' ? 'twiStatus' : 'englishStatus');
const noteOf = (layer) => (layer === 'twi' ? 'twiNote' : 'englishNote');
const editorOf = (layer) => (layer === 'twi' ? 'twiEditedById' : 'englishEditedById');
const LAYER_NAME = { twi: 'transcription', english: 'translation' };

/**
 * Writes a time in milliseconds as h:mm:ss, or with milliseconds for subtitles.
 *
 * @param {number} ms Milliseconds.
 * @param {boolean} [srt=false] Subtitle form, 00:01:02,500.
 * @returns {string}
 */
export function clock(ms, srt = false) {
  const t = Math.max(0, Math.round(ms));
  const h = Math.floor(t / 3600000);
  const m = Math.floor((t % 3600000) / 60000);
  const s = Math.floor((t % 60000) / 1000);
  const pad = (n, w = 2) => String(n).padStart(w, '0');
  return srt ? `${pad(h)}:${pad(m)}:${pad(s)},${pad(t % 1000, 3)}` : `${h}:${pad(m)}:${pad(s)}`;
}

// ---------------------------------------------------------------------------------------------------------------
// Who can do the work

/**
 * The active staff who hold a permission, by name, for choosing a transcriber or translator.
 *
 * @param {string} perm The permission.
 * @returns {Promise<object[]>}
 */
export async function staffWith(perm) {
  return models.User.findAll({
    where: { status: 'active', userType: 'staff' },
    attributes: ['id', 'fullName'],
    include: [
      {
        model: models.Role,
        as: 'roles',
        attributes: [],
        required: true,
        through: { attributes: [] },
        include: [
          {
            model: models.Permission,
            as: 'permissions',
            attributes: [],
            required: true,
            where: { code: perm },
            through: { attributes: [] },
          },
        ],
      },
    ],
    order: [['fullName', 'ASC']],
  });
}

/**
 * Checks that a user may be given the work: an active staff member holding the permission.
 *
 * @param {string|null|undefined} userId The person.
 * @param {string} perm The permission the work needs.
 * @param {string} field The form field, for the error.
 * @returns {Promise<void>}
 */
async function assertCanDo(userId, perm, field) {
  if (!userId) return;
  const ok = (await staffWith(perm)).some((u) => u.id === userId);
  if (!ok)
    throw validationError([
      { path: field, message: `Choose someone who can ${perm === 'av.transcribe' ? 'transcribe' : 'translate'}` },
    ]);
}

/**
 * Tells whether the user may work on a layer of a recording now: it must be in that layer's working stage, and the
 * user must be the person assigned to it or manage the work.
 *
 * @param {object} r The recording.
 * @param {string} layer "twi" or "english".
 * @param {object} user The principal.
 * @returns {boolean}
 */
function canWork(r, layer, user) {
  const stage = LAYER_STAGES[layer];
  if (r.status !== stage.work) return false;
  return (can(user, stage.perm) && r[stage.assignee] === user.id) || can(user, 'av.manage');
}

/**
 * Tells whether the user may review a layer of a recording now: it must be in that layer's review stage, and the user
 * must hold the review permission and not be the person who did the work.
 *
 * @param {object} r The recording.
 * @param {string} layer "twi" or "english".
 * @param {object} user The principal.
 * @returns {boolean}
 */
function canReview(r, layer, user) {
  const stage = LAYER_STAGES[layer];
  return r.status === stage.review && can(user, 'av.review') && r[stage.assignee] !== user.id;
}

/**
 * The layer worked on or reviewed in a recording's current stage, if any.
 *
 * @param {object} r The recording.
 * @returns {'twi'|'english'|null}
 */
const layerOf = (r) =>
  ['transcription', 'transcription_review'].includes(r.status)
    ? 'twi'
    : ['translation', 'translation_review'].includes(r.status)
      ? 'english'
      : null;

// ---------------------------------------------------------------------------------------------------------------
// Recordings

/**
 * The record group recordings go into by default: the one set up for audio-visual recordings, if it exists.
 *
 * @returns {Promise<string|null>}
 */
async function defaultUnitId() {
  return (await models.Unit.findOne({ where: { code: 'AV', active: true }, attributes: ['id'] }))?.id ?? null;
}

/**
 * Registers a recording. With `itemId` it is attached to a record already in the catalogue (of the kind "recording");
 * otherwise a record is registered for it in the chosen record group (by default the audio-visual group), with the
 * thirty-year rule deciding access unless chosen.
 *
 * @param {object} data Validated details.
 * @param {object} user The principal.
 * @returns {Promise<object>} The recording.
 */
export async function createRecording(data, user) {
  const { itemId, title, unitId, classId, archivalReference, accessLevel, ...details } = data;
  return sequelize.transaction(async (t) => {
    let item;
    if (itemId) {
      item = await models.Item.findByPk(itemId, { transaction: t });
      if (!item) throw notFound('Record');
      if (item.itemType !== 'recording') throw badRequest('That record is not a recording');
      if (await models.Recording.findOne({ where: { itemId }, transaction: t }))
        throw conflict('That record already has a recording');
    } else {
      const year = details.recordedOn ? Number(details.recordedOn.slice(0, 4)) : null;
      item = await registerItem(
        {
          itemType: 'recording',
          title,
          unitId: unitId || (await defaultUnitId()),
          classId: classId || null,
          archivalReference: archivalReference || null,
          accessLevel: accessLevel || undefined,
          dateExpression: details.recordedOn || null,
          yearStart: year,
          language: details.language || 'Twi',
          description: [details.event, details.parties && `Parties: ${details.parties}`, details.place]
            .filter(Boolean)
            .join('. '),
          copiesAllowed: false,
          needsDigitisation: false,
        },
        user,
        { transaction: t },
      );
    }
    const r = await models.Recording.create(
      { ...details, itemId: item.id, status: 'awaiting_transcriber' },
      { transaction: t },
    );
    await audit(
      {
        action: 'recording.create',
        resourceType: 'Recording',
        resourceId: r.id,
        after: { itemId: item.id, ...details },
      },
      { transaction: t },
    );
    return r;
  });
}

/**
 * Changes a recording's details.
 *
 * @param {string} id The recording.
 * @param {object} data Validated changes with the version the editor started from.
 * @returns {Promise<object>}
 */
export async function updateRecording(id, { version, ...changes }) {
  return sequelize.transaction(async (t) => {
    const r = await models.Recording.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!r) throw notFound('Recording');
    if (version !== undefined && r.version !== version)
      throw conflict('Someone else has changed this recording since you opened it. Reload it.');
    const before = r.toJSON();
    await r.update(changes, { transaction: t });
    await audit(
      { action: 'recording.update', resourceType: 'Recording', resourceId: id, ...diff(before, r) },
      { transaction: t },
    );
    return r;
  });
}

/**
 * Segment counts by state for each layer of the given recordings.
 *
 * @param {string[]} ids Recording identifiers.
 * @returns {Promise<Record<string, object>>} Progress by recording.
 */
async function progressOf(ids) {
  if (!ids.length) return {};
  const rows = await models.RecordingSegment.findAll({
    where: { recordingId: ids },
    attributes: [
      'recordingId',
      'twiStatus',
      'englishStatus',
      [sequelize.fn('COUNT', sequelize.col('id')), 'n'],
      [sequelize.fn('SUM', sequelize.literal('endMs - startMs')), 'ms'],
    ],
    group: ['recordingId', 'twiStatus', 'englishStatus'],
    raw: true,
  });
  const out = {};
  for (const row of rows) {
    const p = (out[row.recordingId] ||= {
      segments: 0,
      coveredMs: 0,
      twi: { draft: 0, submitted: 0, approved: 0, returned: 0 },
      english: { draft: 0, submitted: 0, approved: 0, returned: 0 },
    });
    const n = Number(row.n);
    p.segments += n;
    p.coveredMs += Number(row.ms) || 0;
    p.twi[row.twiStatus] += n;
    p.english[row.englishStatus] += n;
  }
  return out;
}

const EMPTY_PROGRESS = {
  segments: 0,
  coveredMs: 0,
  twi: { draft: 0, submitted: 0, approved: 0, returned: 0 },
  english: { draft: 0, submitted: 0, approved: 0, returned: 0 },
};

/**
 * The recordings, newest first: by stage, the user's own work ("mine": assigned to them in a working stage), those
 * waiting for review by someone else ("review"), or words in the record's title or reference, the case or the
 * parties. Each carries its segment progress.
 *
 * @param {{ status?: string, queue?: 'mine'|'review', q?: string, page: number, pageSize: number }} query
 * @param {object} user The principal.
 * @returns {Promise<{ rows: object[], count: number, statusCounts: Record<string, number> }>}
 */
export async function listRecordings({ status, queue, q, page, pageSize }, user) {
  const base = {};
  if (q)
    base[Op.or] = [
      { event: { [Op.like]: containsPattern(q) } },
      { parties: { [Op.like]: containsPattern(q) } },
      { '$item.title$': { [Op.like]: containsPattern(q) } },
      { '$item.archivalReference$': { [Op.like]: containsPattern(q) } },
      { '$item.referenceCode$': { [Op.like]: containsPattern(q) } },
    ];
  const where = { ...base };
  if (status) where.status = status;
  if (queue === 'mine')
    where[Op.and] = [
      {
        [Op.or]: [
          { status: 'transcription', transcriberId: user.id },
          { status: 'translation', translatorId: user.id },
        ],
      },
    ];
  if (queue === 'review')
    where[Op.and] = [
      {
        [Op.or]: [
          {
            status: 'transcription_review',
            [Op.or]: [{ transcriberId: { [Op.ne]: user.id } }, { transcriberId: null }],
          },
          {
            status: 'translation_review',
            [Op.or]: [{ translatorId: { [Op.ne]: user.id } }, { translatorId: null }],
          },
        ],
      },
    ];
  const itemInclude = { model: models.Item, as: 'item', attributes: itemAttrs };
  const [result, counts] = await Promise.all([
    models.Recording.findAndCountAll({
      where,
      include: [itemInclude, ...users('transcriber', 'translator')],
      attributes: { exclude: ['storageKey'] },
      order: [['createdAt', 'DESC']],
      distinct: true,
      subQuery: false,
      ...pageParams({ page, pageSize }),
    }),
    models.Recording.findAll({
      where: base,
      include: [{ ...itemInclude, attributes: [] }],
      attributes: ['status', [sequelize.fn('COUNT', sequelize.col('Recording.id')), 'n']],
      group: ['Recording.status'],
      raw: true,
    }),
  ]);
  const progress = await progressOf(result.rows.map((r) => r.id));
  return {
    rows: result.rows.map((r) => ({ ...r.toJSON(), progress: progress[r.id] || EMPTY_PROGRESS })),
    count: result.count,
    statusCounts: Object.fromEntries(counts.map((c) => [c.status, Number(c.n)])),
  };
}

/**
 * The backlog: how many recordings and hours are at each stage, how many have no file yet, and each transcriber's
 * and translator's work in hand.
 *
 * @returns {Promise<object>}
 */
export async function backlog() {
  const [byStage, noFile, people] = await Promise.all([
    models.Recording.findAll({
      attributes: [
        'status',
        [sequelize.fn('COUNT', sequelize.col('id')), 'n'],
        [sequelize.fn('SUM', sequelize.col('durationSeconds')), 'seconds'],
      ],
      group: ['status'],
      raw: true,
    }),
    models.Recording.count({ where: { storageKey: null } }),
    models.Recording.findAll({
      where: { status: ['transcription', 'transcription_review', 'translation', 'translation_review'] },
      attributes: ['status', 'transcriberId', 'translatorId', 'durationSeconds'],
      include: users('transcriber', 'translator'),
    }),
  ]);
  const workload = {};
  for (const r of people) {
    const layer = layerOf(r);
    const who = layer === 'twi' ? r.transcriber : r.translator;
    if (!who) continue;
    const w = (workload[who.id] ||= { id: who.id, fullName: who.fullName, working: 0, inReview: 0, seconds: 0 });
    if (r.status.endsWith('_review')) w.inReview += 1;
    else w.working += 1;
    w.seconds += r.durationSeconds || 0;
  }
  return {
    stages: Object.fromEntries(
      byStage.map((s) => [s.status, { recordings: Number(s.n), seconds: Number(s.seconds) || 0 }]),
    ),
    withoutFile: noFile,
    workload: Object.values(workload).sort((a, b) => a.fullName.localeCompare(b.fullName)),
  };
}

/**
 * Loads a recording or fails with 404.
 *
 * @param {string} id The recording.
 * @param {object} [options] Sequelize options.
 * @returns {Promise<object>}
 */
async function load(id, options = {}) {
  const r = await models.Recording.findByPk(id, options);
  if (!r) throw notFound('Recording');
  return r;
}

/**
 * One recording with its record, people, segments in time order and what the user may do with it.
 *
 * @param {string} id The recording.
 * @param {object} user The principal.
 * @returns {Promise<object>}
 */
export async function getRecording(id, user) {
  const r = await models.Recording.findByPk(id, {
    attributes: { exclude: ['storageKey'] },
    include: [
      {
        model: models.Item,
        as: 'item',
        attributes: [...itemAttrs, 'dateExpression'],
        include: [{ model: models.Unit, as: 'unit', attributes: ['id', 'code', 'name'] }],
      },
      ...users('transcriber', 'translator', 'assignedBy', 'uploadedBy'),
    ],
  });
  if (!r) throw notFound('Recording');
  const segments = await models.RecordingSegment.findAll({
    where: { recordingId: id },
    include: users('twiEditedBy', 'englishEditedBy'),
    order: [
      ['startMs', 'ASC'],
      ['createdAt', 'ASC'],
    ],
  });
  const progress = (await progressOf([id]))[id] || EMPTY_PROGRESS;
  const layer = layerOf(r);
  return {
    ...r.toJSON(),
    hasMedia: Boolean(r.originalFilename),
    playable: PLAYABLE_MEDIA.includes(r.mediaType),
    segments,
    progress,
    layer,
    can: {
      manage: can(user, 'av.manage'),
      work: layer ? canWork(r, layer, user) : false,
      review: layer ? canReview(r, layer, user) : false,
      segment: r.status === 'transcription' && canWork(r, 'twi', user),
      submit:
        (r.status === 'transcription' && canWork(r, 'twi', user)) ||
        (r.status === 'translation' && canWork(r, 'english', user)),
    },
  };
}

/**
 * Keeps the recording's video or sound file, replacing any earlier one. The file's content must be audio or video.
 * Files up to the scanner's limit are checked for malware (an infected file is refused, and so is any file while the
 * scanner cannot be reached); larger ones are kept as not scanned.
 *
 * @param {string} id The recording.
 * @param {object} file The temporary file from Multer.
 * @param {{ durationSeconds?: number }} meta Length read by the browser.
 * @param {object} user The principal.
 * @returns {Promise<object>}
 */
export async function attachMedia(id, file, { durationSeconds }, user) {
  const r = await load(id);
  const { mediaType } = await detectType(file.path);
  if (!mediaType || !MEDIA_TYPES.includes(mediaType))
    throw badRequest(
      `"${file.originalname}" is not a video or sound file this system accepts (MP4, WebM, MP3, M4A, WAV, Ogg, MOV, AVI, MKV)`,
    );
  let malwareStatus = 'skipped';
  if (file.size <= env.AV_SCAN_MAX_MB * 1024 * 1024) {
    const scan = await scanFile(file.path);
    if (scan.status === 'infected') throw badRequest('The file failed the malware scan');
    if (scan.status === 'error') throw badRequest('The malware scanner could not be reached. Try again shortly.');
    malwareStatus = scan.status;
  }
  const sha256 = await sha256File(file.path);
  const key = buildKey('recordings', file.originalname);
  await storage.put(key, fs.createReadStream(file.path), { contentType: mediaType });
  const old = r.storageKey;
  try {
    await sequelize.transaction(async (t) => {
      await r.update(
        {
          originalFilename: file.originalname.slice(0, 500),
          mediaType,
          sizeBytes: file.size,
          sha256,
          storageKey: key,
          malwareStatus,
          uploadedById: user.id,
          uploadedAt: new Date(),
          ...(durationSeconds ? { durationSeconds: Math.round(durationSeconds) } : {}),
        },
        { transaction: t },
      );
      await audit(
        {
          action: old ? 'recording.media_replaced' : 'recording.media_added',
          resourceType: 'Recording',
          resourceId: id,
          after: { filename: file.originalname, mediaType, sizeBytes: file.size, sha256, malwareStatus },
        },
        { transaction: t },
      );
    });
  } catch (err) {
    await storage.remove(key).catch(() => {});
    throw err;
  }
  if (old) await storage.remove(old).catch(() => {});
  return r;
}

/**
 * The stored media of a recording, for playing or downloading.
 *
 * @param {string} id The recording.
 * @returns {Promise<{ key: string, mediaType: string, filename: string }>}
 */
export async function media(id) {
  const r = await load(id);
  if (!r.storageKey) throw notFound('Recording file');
  return { key: r.storageKey, mediaType: r.mediaType, filename: r.originalFilename };
}

/**
 * Assigns the transcriber and translator. Assigning a transcriber to a recording waiting for one starts the
 * transcription. Each newly assigned person is told.
 *
 * @param {string} id The recording.
 * @param {{ transcriberId?: string|null, translatorId?: string|null }} input
 * @param {object} user The principal.
 * @returns {Promise<object>}
 */
export async function assign(id, { transcriberId, translatorId }, user) {
  await assertCanDo(transcriberId, 'av.transcribe', 'transcriberId');
  await assertCanDo(translatorId, 'av.translate', 'translatorId');
  const told = [];
  const r = await sequelize.transaction(async (t) => {
    const rec = await load(id, { transaction: t, lock: t.LOCK.UPDATE });
    if (rec.status === 'completed') throw conflict('This recording is completed');
    const changes = { assignedById: user.id };
    if (transcriberId !== undefined) {
      if (['transcription_review', 'translation', 'translation_review'].includes(rec.status) && !transcriberId)
        throw badRequest('The transcription is done; the transcriber cannot be removed');
      changes.transcriberId = transcriberId;
      if (transcriberId && transcriberId !== rec.transcriberId) told.push(['twi', transcriberId]);
    }
    if (translatorId !== undefined) {
      changes.translatorId = translatorId;
      if (translatorId && translatorId !== rec.translatorId) told.push(['english', translatorId]);
    }
    if (rec.status === 'awaiting_transcriber' && (changes.transcriberId ?? rec.transcriberId))
      changes.status = recordingWorkflow.next(rec.status, 'assign');
    const before = rec.toJSON();
    await rec.update(changes, { transaction: t });
    await audit(
      { action: 'recording.assigned', resourceType: 'Recording', resourceId: id, ...diff(before, rec) },
      { transaction: t },
    );
    return rec;
  });
  const item = await models.Item.findByPk(r.itemId, { attributes: ['title'] });
  for (const [layer, userId] of told)
    await notifyUsers([userId], {
      eventType: 'av.assigned',
      title: `Recording to ${layer === 'twi' ? 'transcribe' : 'translate'}: ${item.title}`,
      body:
        layer === 'english' && r.status !== 'translation'
          ? 'You will be told when the transcription is approved and ready to translate.'
          : 'It is in your work.',
      link: `/staff/recordings/${r.id}`,
      entityType: 'Recording',
      entityId: r.id,
    });
  return r;
}

// ---------------------------------------------------------------------------------------------------------------
// Segments

/**
 * Records one revision of a segment.
 *
 * @param {object} seg The segment, after the change.
 * @param {string} layer "twi" or "english".
 * @param {string} action What happened.
 * @param {object} user Who did it.
 * @param {import('sequelize').Transaction} t
 * @param {string} [note]
 * @returns {Promise<object>}
 */
function revise(seg, layer, action, user, t, note) {
  return models.SegmentRevision.create(
    {
      segmentId: seg.id,
      recordingId: seg.recordingId,
      layer,
      action,
      text: seg[textOf(layer)],
      speaker: seg.speaker,
      startMs: seg.startMs,
      endMs: seg.endMs,
      note: note || null,
      userId: user.id,
    },
    { transaction: t },
  );
}

/**
 * Checks a segment's times: start before end, within the recording's length when known, and not overlapping another
 * segment.
 *
 * @param {object} r The recording.
 * @param {{ startMs: number, endMs: number }} span The times.
 * @param {string|null} exceptId The segment being changed, left out of the overlap check.
 * @param {import('sequelize').Transaction} t
 * @returns {Promise<void>}
 */
async function assertSpan(r, { startMs, endMs }, exceptId, t) {
  if (!(endMs > startMs)) throw validationError([{ path: 'endMs', message: 'The end must come after the start' }]);
  if (r.durationSeconds && endMs > r.durationSeconds * 1000 + 1000)
    throw validationError([
      { path: 'endMs', message: `The recording is only ${clock(r.durationSeconds * 1000)} long` },
    ]);
  const clash = await models.RecordingSegment.findOne({
    where: {
      recordingId: r.id,
      startMs: { [Op.lt]: endMs },
      endMs: { [Op.gt]: startMs },
      ...(exceptId && { id: { [Op.ne]: exceptId } }),
    },
    transaction: t,
  });
  if (clash)
    throw validationError([
      { path: 'startMs', message: `It overlaps the segment ${clock(clash.startMs)}–${clock(clash.endMs)}` },
    ]);
}

/**
 * Adds a segment while the recording is being transcribed.
 *
 * @param {string} id The recording.
 * @param {{ startMs: number, endMs: number, speaker?: string, twiText?: string }} data
 * @param {object} user The principal.
 * @returns {Promise<object>} The segment.
 */
export async function addSegment(id, data, user) {
  return sequelize.transaction(async (t) => {
    const r = await load(id, { transaction: t, lock: t.LOCK.UPDATE });
    if (r.status !== 'transcription') throw conflict('Segments are added while the recording is being transcribed');
    if (!canWork(r, 'twi', user)) throw forbidden('This recording is assigned to another transcriber');
    await assertSpan(r, data, null, t);
    const seg = await models.RecordingSegment.create(
      {
        recordingId: id,
        startMs: data.startMs,
        endMs: data.endMs,
        speaker: data.speaker || null,
        twiText: data.twiText || null,
        twiEditedById: user.id,
      },
      { transaction: t },
    );
    await revise(seg, 'twi', 'create', user, t);
    return seg;
  });
}

/**
 * Changes a segment's text (Twi while transcribing, English while translating), and while transcribing its times and
 * speaker. A returned text becomes a draft again. Refused when someone else saved the segment since it was opened.
 *
 * @param {string} id The recording.
 * @param {string} segmentId The segment.
 * @param {{ version: number, layer: string, text?: string, speaker?: string, startMs?: number, endMs?: number }} data
 * @param {object} user The principal.
 * @returns {Promise<object>} The segment.
 */
export async function updateSegment(id, segmentId, { version, layer, text, speaker, startMs, endMs }, user) {
  return sequelize.transaction(async (t) => {
    const r = await load(id, { transaction: t, lock: t.LOCK.UPDATE });
    const seg = await models.RecordingSegment.findOne({ where: { id: segmentId, recordingId: id }, transaction: t });
    if (!seg) throw notFound('Segment');
    if (r.status !== LAYER_STAGES[layer].work)
      throw conflict(`The ${LAYER_NAME[layer]} can only be changed while the recording is at that stage`);
    if (!canWork(r, layer, user))
      throw forbidden(`This recording is assigned to another ${layer === 'twi' ? 'transcriber' : 'translator'}`);
    if (seg.version !== version) throw conflict('Someone else has saved this segment since you opened it. Reload it.');
    const st = seg[statusOf(layer)];
    if (!textWorkflow.can(st, 'edit'))
      throw conflict(`This segment's ${LAYER_NAME[layer]} is ${st} and cannot be changed`);
    const changes = {};
    if (text !== undefined) changes[textOf(layer)] = text || null;
    if (layer === 'twi') {
      if (speaker !== undefined) changes.speaker = speaker || null;
      if (startMs !== undefined || endMs !== undefined) {
        const span = { startMs: startMs ?? seg.startMs, endMs: endMs ?? seg.endMs };
        await assertSpan(r, span, seg.id, t);
        Object.assign(changes, span);
      }
    } else if (speaker !== undefined || startMs !== undefined || endMs !== undefined)
      throw badRequest('Times and speakers are set during transcription');
    changes[statusOf(layer)] = textWorkflow.next(st, 'edit');
    changes[editorOf(layer)] = user.id;
    await seg.update(changes, { transaction: t });
    await revise(seg, layer, 'edit', user, t);
    return seg;
  });
}

/**
 * Removes a segment while transcribing, unless its transcription was approved. It is kept, with its revisions, but no
 * longer shown.
 *
 * @param {string} id The recording.
 * @param {string} segmentId The segment.
 * @param {object} user The principal.
 * @returns {Promise<void>}
 */
export async function deleteSegment(id, segmentId, user) {
  await sequelize.transaction(async (t) => {
    const r = await load(id, { transaction: t, lock: t.LOCK.UPDATE });
    if (r.status !== 'transcription') throw conflict('Segments are removed while the recording is being transcribed');
    if (!canWork(r, 'twi', user)) throw forbidden('This recording is assigned to another transcriber');
    const seg = await models.RecordingSegment.findOne({ where: { id: segmentId, recordingId: id }, transaction: t });
    if (!seg) throw notFound('Segment');
    if (seg.twiStatus === 'approved') throw conflict('An approved segment cannot be removed');
    await revise(seg, 'twi', 'delete', user, t);
    // Soft removal: the segment and its revisions stay in the database.
    await seg.destroy({ transaction: t });
  });
}

/**
 * Submits the transcription or translation for review: every segment must have its text (the approved ones are kept
 * as they are); drafts and returned texts become submitted. Reviewers are told.
 *
 * @param {string} id The recording.
 * @param {object} user The principal.
 * @returns {Promise<object>}
 */
export async function submit(id, user) {
  let layer;
  const r = await sequelize.transaction(async (t) => {
    const rec = await load(id, { transaction: t, lock: t.LOCK.UPDATE });
    layer = layerOf(rec);
    if (!layer || rec.status !== LAYER_STAGES[layer].work) throw conflict('There is nothing to submit at this stage');
    if (!canWork(rec, layer, user)) throw forbidden();
    const segs = await models.RecordingSegment.findAll({ where: { recordingId: id }, transaction: t });
    if (!segs.length) throw badRequest('Divide the recording into segments and transcribe them first');
    const empty = segs.filter((s) => s[statusOf(layer)] !== 'approved' && !s[textOf(layer)]?.trim());
    if (empty.length)
      throw new AppError(
        422,
        'SEGMENTS_EMPTY',
        `${empty.length} segment${empty.length === 1 ? ' has' : 's have'} no ${layer === 'twi' ? 'Twi text' : 'English translation'} yet`,
        empty.map((s) => ({ path: s.id, message: `${clock(s.startMs)}–${clock(s.endMs)}` })),
      );
    for (const s of segs) {
      if (s[statusOf(layer)] === 'approved') continue;
      await s.update({ [statusOf(layer)]: textWorkflow.next(s[statusOf(layer)], 'submit') }, { transaction: t });
      await revise(s, layer, 'submit', user, t);
    }
    const action = layer === 'twi' ? 'submit_transcription' : 'submit_translation';
    await rec.update(
      {
        status: recordingWorkflow.next(rec.status, action),
        ...(layer === 'twi' ? { transcriptionSubmittedAt: new Date() } : { translationSubmittedAt: new Date() }),
      },
      { transaction: t },
    );
    await audit({ action: `recording.${action}`, resourceType: 'Recording', resourceId: id }, { transaction: t });
    return rec;
  });
  const item = await models.Item.findByPk(r.itemId, { attributes: ['title'] });
  await notifyPermissionHolders(
    ['av.review'],
    {
      eventType: 'av.review_ready',
      title: `${layer === 'twi' ? 'Transcription' : 'Translation'} to review: ${item.title}`,
      body: `Submitted by ${user.fullName}`,
      link: `/staff/recordings/${r.id}`,
      entityType: 'Recording',
      entityId: r.id,
    },
    { except: user.id },
  );
  return r;
}

/**
 * Once no segment of the layer under review is still waiting, moves the recording on: back to the transcriber or
 * translator if any segment was returned, otherwise on to translation (or completed). The person concerned is told.
 *
 * @param {object} r The recording (locked).
 * @param {string} layer "twi" or "english".
 * @param {import('sequelize').Transaction} t
 * @returns {Promise<{ outcome: string|null }>} "returned", "approved" or null while review continues.
 */
async function settle(r, layer, t) {
  const segs = await models.RecordingSegment.findAll({
    where: { recordingId: r.id },
    attributes: ['id', statusOf(layer)],
    transaction: t,
  });
  if (segs.some((s) => s[statusOf(layer)] === 'submitted')) return { outcome: null };
  const returned = segs.filter((s) => s[statusOf(layer)] === 'returned').length;
  const action = `${layer === 'twi' ? 'transcription' : 'translation'}_${returned ? 'returned' : 'approved'}`;
  const changes = { status: recordingWorkflow.next(r.status, action) };
  if (action === 'transcription_approved') changes.transcriptionApprovedAt = new Date();
  if (action === 'translation_approved') changes.completedAt = new Date();
  await r.update(changes, { transaction: t });
  await audit(
    { action: `recording.${action}`, resourceType: 'Recording', resourceId: r.id, metadata: { returned } },
    { transaction: t },
  );
  return { outcome: returned ? 'returned' : 'approved', returned };
}

/**
 * Tells the people concerned how a review ended.
 *
 * @param {object} r The recording, after the review.
 * @param {string} layer "twi" or "english".
 * @param {{ outcome: string|null, returned?: number }} result
 * @returns {Promise<void>}
 */
async function announce(r, layer, { outcome, returned }) {
  if (!outcome) return;
  const item = await models.Item.findByPk(r.itemId, { attributes: ['title'] });
  const link = `/staff/recordings/${r.id}`;
  const base = { link, entityType: 'Recording', entityId: r.id };
  if (outcome === 'returned')
    return notifyUsers([layer === 'twi' ? r.transcriberId : r.translatorId], {
      ...base,
      eventType: 'av.returned',
      title: `${returned} segment${returned === 1 ? '' : 's'} returned: ${item.title}`,
      body: 'Read the reviewer’s notes, correct the segments and submit again.',
    });
  if (layer === 'twi')
    return notifyUsers([r.transcriberId, r.translatorId], {
      ...base,
      eventType: 'av.approved',
      title: `Transcription approved: ${item.title}`,
      body: r.translatorId ? 'It is ready to translate into English.' : 'Assign a translator to continue.',
    });
  return notifyUsers([r.transcriberId, r.translatorId, r.assignedById], {
    ...base,
    eventType: 'av.approved',
    title: `Translation approved: ${item.title}`,
    body: 'The transcript and translation are complete.',
  });
}

/**
 * Approves or returns submitted segments of the layer under review. Returning needs a note. The reviewer may not be
 * the person assigned to that layer. When no submitted segment is left, the recording moves on (see `settle`).
 *
 * @param {string} id The recording.
 * @param {{ decisions: Array<{ segmentId: string, decision: 'approve'|'return', note?: string }> }} input
 * @param {object} user The principal.
 * @returns {Promise<{ outcome: string|null }>}
 */
export async function review(id, { decisions }, user) {
  let layer;
  let rec;
  const result = await sequelize.transaction(async (t) => {
    rec = await load(id, { transaction: t, lock: t.LOCK.UPDATE });
    layer = layerOf(rec);
    if (!layer || rec.status !== LAYER_STAGES[layer].review) throw conflict('This recording is not waiting for review');
    if (!can(user, 'av.review')) throw forbidden();
    if (!canReview(rec, layer, user)) throw forbidden(`You cannot review your own ${LAYER_NAME[layer]}`);
    const segs = await models.RecordingSegment.findAll({
      where: { recordingId: id, id: decisions.map((d) => d.segmentId) },
      transaction: t,
    });
    if (segs.length !== new Set(decisions.map((d) => d.segmentId)).size) throw notFound('Segment');
    const byId = new Map(segs.map((s) => [s.id, s]));
    for (const d of decisions) {
      const s = byId.get(d.segmentId);
      if (d.decision === 'return' && !d.note?.trim())
        throw validationError([{ path: d.segmentId, message: 'Say what needs correcting' }]);
      const next = textWorkflow.next(s[statusOf(layer)], d.decision);
      await s.update(
        { [statusOf(layer)]: next, [noteOf(layer)]: d.decision === 'return' ? d.note.trim() : null },
        { transaction: t },
      );
      await revise(s, layer, d.decision, user, t, d.note);
    }
    return settle(rec, layer, t);
  });
  await announce(rec, layer, result);
  return result;
}

/**
 * Approves every segment of the layer under review that is still waiting.
 *
 * @param {string} id The recording.
 * @param {object} user The principal.
 * @returns {Promise<{ outcome: string|null }>}
 */
export async function approveRemaining(id, user) {
  const r = await load(id);
  const layer = layerOf(r);
  if (!layer) throw conflict('This recording is not waiting for review');
  const waiting = await models.RecordingSegment.findAll({
    where: { recordingId: id, [statusOf(layer)]: 'submitted' },
    attributes: ['id'],
  });
  if (!waiting.length) throw conflict('No segments are waiting for review');
  return review(id, { decisions: waiting.map((s) => ({ segmentId: s.id, decision: 'approve' })) }, user);
}

/**
 * Every revision of a segment, newest first.
 *
 * @param {string} id The recording.
 * @param {string} segmentId The segment.
 * @returns {Promise<object[]>}
 */
export async function revisions(id, segmentId) {
  return models.SegmentRevision.findAll({
    where: { recordingId: id, segmentId },
    include: users('user'),
    order: [['createdAt', 'DESC']],
  });
}

/**
 * The transcript as plain text (Twi, English or both, with times and speakers) or as SRT subtitles of one language.
 *
 * @param {string} id The recording.
 * @param {{ layer: 'twi'|'english'|'both', format: 'txt'|'srt' }} options
 * @returns {Promise<{ body: string, filename: string }>}
 */
export async function transcript(id, { layer, format }) {
  const r = await models.Recording.findByPk(id, {
    include: [{ model: models.Item, as: 'item', attributes: itemAttrs }],
  });
  if (!r) throw notFound('Recording');
  const segs = await models.RecordingSegment.findAll({ where: { recordingId: id }, order: [['startMs', 'ASC']] });
  const ref = r.item.archivalReference || r.item.referenceCode;
  const base = `${ref} ${layer === 'both' ? 'transcript' : layer}`.replace(/[^\w.-]+/g, '_');
  if (format === 'srt') {
    const field = textOf(layer === 'english' ? 'english' : 'twi');
    const body = segs
      .filter((s) => s[field])
      .map((s, i) => `${i + 1}\n${clock(s.startMs, true)} --> ${clock(s.endMs, true)}\n${s[field].trim()}\n`)
      .join('\n');
    return { body, filename: `${base}.srt` };
  }
  const lines = [
    `${ref}  ${r.item.title}`,
    [r.recordedOn && `Recorded ${r.recordedOn}`, r.event, r.parties && `Parties: ${r.parties}`, r.place]
      .filter(Boolean)
      .join('. '),
    `Transcription: ${r.transcriptionApprovedAt ? 'approved' : 'not yet approved'}. Translation: ${r.completedAt ? 'approved' : 'not yet approved'}.`,
    '',
  ];
  for (const s of segs) {
    lines.push(`[${clock(s.startMs)}–${clock(s.endMs)}]${s.speaker ? ` ${s.speaker}:` : ''}`);
    if (layer !== 'english') lines.push(s.twiText?.trim() || '(not transcribed)');
    if (layer !== 'twi')
      lines.push(`${layer === 'both' ? 'English: ' : ''}${s.englishText?.trim() || '(not translated)'}`);
    lines.push('');
  }
  return { body: lines.join('\r\n'), filename: `${base}.txt` };
}
