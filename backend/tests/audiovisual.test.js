/**
 * Integration tests for audio-visual recordings: registering a recording as a record, its sound file (played with
 * byte ranges), assigning a transcriber and translator, segments (times checked, overlaps refused, only the assigned
 * transcriber), submitting, review segment by segment (never one's own work, returns with notes going back to the
 * transcriber), translation of the approved Twi, completion, revisions, the queues, the backlog and the transcript.
 *
 * @author Kwasi Adabo Boakye
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { models } from '../src/database/models/index.js';
import { loginAs, uniq } from './helpers.js';

let head;
let archivist;
let transcriber;
let translator;

/**
 * Two seconds of silence as a WAV file.
 *
 * @returns {Buffer}
 */
function wav() {
  const n = 8000 * 2;
  const b = Buffer.alloc(44 + n, 128);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + n, 4);
  b.write('WAVE', 8);
  b.write('fmt ', 12);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24);
  b.writeUInt32LE(8000, 28);
  b.writeUInt16LE(1, 32);
  b.writeUInt16LE(8, 34);
  b.write('data', 36);
  b.writeUInt32LE(n, 40);
  return b;
}

/**
 * Registers a recording with its file and assigns the demonstration transcriber and translator.
 *
 * @returns {Promise<object>} The recording.
 */
async function assigned() {
  const made = await head.post('/api/v1/recordings').send({
    title: `Arbitration ${uniq('R')}`,
    recordedOn: '2003-05-14',
    event: 'Arbitration on the Asokore stool lands',
    parties: 'Nana Asokorehene and the Kumawu stool',
    durationSeconds: 1800,
  });
  expect(made.status).toBe(201);
  const people = await head.get('/api/v1/recordings/people');
  const tr = people.body.data.transcribers.find((u) => u.id === transcriber.user.id);
  const tl = people.body.data.translators.find((u) => u.id === translator.user.id);
  expect(tr && tl).toBeTruthy();
  const a = await head
    .put(`/api/v1/recordings/${made.body.data.id}/assignment`)
    .send({ transcriberId: tr.id, translatorId: tl.id });
  expect(a.body.data.status).toBe('transcription');
  return a.body.data;
}

beforeAll(async () => {
  [head, archivist, transcriber, translator] = await Promise.all([
    loginAs('head'),
    loginAs('archivist'),
    loginAs('transcriber'),
    loginAs('translator'),
  ]);
});

describe('recordings', () => {
  it('are registered as records in the audio-visual group, with their file played by byte ranges', async () => {
    const made = await head.post('/api/v1/recordings').send({ title: 'Akwasidae durbar', recordedOn: '2001-02-04' });
    expect(made.status).toBe(201);
    const r = made.body.data;
    expect(r).toMatchObject({ status: 'awaiting_transcriber', hasMedia: false, language: 'Twi' });
    expect(r.item.unit.code).toBe('AV');
    const item = await models.Item.findByPk(r.item.id);
    expect(item).toMatchObject({ itemType: 'recording', yearStart: 2001, accessLevel: 'closed' });

    // Only those who manage the work register recordings; transcribers can read them.
    expect((await transcriber.post('/api/v1/recordings').send({ title: 'X' })).status).toBe(403);

    const bad = await head.post(`/api/v1/recordings/${r.id}/media`).attach('file', Buffer.from('not audio'), 'x.mp3');
    expect(bad.status).toBe(400);
    const up = await head
      .post(`/api/v1/recordings/${r.id}/media`)
      .field('durationSeconds', '2')
      .attach('file', wav(), 'durbar.wav');
    expect(up.status).toBe(200);
    expect(up.body.data).toMatchObject({ hasMedia: true, playable: true, mediaType: 'audio/wav', durationSeconds: 2 });
    expect(up.body.data.storageKey).toBeUndefined();

    const part = await transcriber.get(`/api/v1/recordings/${r.id}/media`).set('Range', 'bytes=0-99');
    expect(part.status).toBe(206);
    expect(part.headers['content-range']).toMatch(/^bytes 0-99\//);
  });
});

describe('transcription and translation', () => {
  it('goes segment by segment through review to completion, keeping every revision', async () => {
    const r = await assigned();
    const base = `/api/v1/recordings/${r.id}`;

    // The transcriber's queue holds it; the translator's does not yet.
    const mine = await transcriber.get('/api/v1/recordings').query({ queue: 'mine' });
    expect(mine.body.data.map((x) => x.id)).toContain(r.id);
    const theirs = await translator.get('/api/v1/recordings').query({ queue: 'mine' });
    expect(theirs.body.data.map((x) => x.id)).not.toContain(r.id);

    // Only the assigned transcriber adds segments, and they may not overlap.
    expect((await translator.post(`${base}/segments`).send({ startMs: 0, endMs: 5000 })).status).toBe(403);
    const s1 = await transcriber
      .post(`${base}/segments`)
      .send({ startMs: 0, endMs: 12000, speaker: 'Okyeame', twiText: 'Nananom, yɛma mo akwaaba.' });
    expect(s1.status).toBe(201);
    expect((await transcriber.post(`${base}/segments`).send({ startMs: 10000, endMs: 20000 })).status).toBe(422);
    expect((await transcriber.post(`${base}/segments`).send({ startMs: 20000, endMs: 15000 })).status).toBe(422);
    const s2 = await transcriber.post(`${base}/segments`).send({ startMs: 12000, endMs: 30000, speaker: 'Asokorehene' });
    const s3 = await transcriber.post(`${base}/segments`).send({ startMs: 30000, endMs: 41000 });
    await transcriber.delete(`${base}/segments/${s3.body.data.id}`).expect(204);

    // Submitting is refused while a segment has no text.
    const early = await transcriber.post(`${base}/submit`);
    expect(early.status).toBe(422);
    expect(early.body.error.message).toMatch(/1 segment has no Twi text/);
    const edited = await transcriber
      .patch(`${base}/segments/${s2.body.data.id}`)
      .send({ version: s2.body.data.version, layer: 'twi', text: 'Me nsa aka asase no.' });
    expect(edited.status).toBe(200);
    // A stale version is refused.
    expect(
      (
        await transcriber
          .patch(`${base}/segments/${s2.body.data.id}`)
          .send({ version: s2.body.data.version, layer: 'twi', text: 'Old' })
      ).status,
    ).toBe(409);
    const sub = await transcriber.post(`${base}/submit`);
    expect(sub.body.data.status).toBe('transcription_review');
    expect(await models.Notification.count({ where: { eventType: 'av.review_ready', entityId: r.id } })).toBeGreaterThan(0);

    // The transcriber cannot review their own work, nor change it while it is under review.
    expect((await transcriber.post(`${base}/review/approve-remaining`)).status).toBe(403);
    expect(
      (
        await transcriber
          .patch(`${base}/segments/${s1.body.data.id}`)
          .send({ version: s1.body.data.version, layer: 'twi', text: 'X' })
      ).status,
    ).toBe(409);

    // The reviewer approves one segment and returns the other with a note; it goes back to the transcriber.
    expect(
      (
        await archivist
          .post(`${base}/review`)
          .send({ decisions: [{ segmentId: s2.body.data.id, decision: 'return' }] })
      ).status,
    ).toBe(422);
    const rev = await archivist.post(`${base}/review`).send({
      decisions: [
        { segmentId: s1.body.data.id, decision: 'approve' },
        { segmentId: s2.body.data.id, decision: 'return', note: 'The speaker says "asase no yɛ me dea".' },
      ],
    });
    expect(rev.body.meta.outcome).toBe('returned');
    expect(rev.body.data.status).toBe('transcription');
    const back = rev.body.data.segments.find((s) => s.id === s2.body.data.id);
    expect(back).toMatchObject({ twiStatus: 'returned', twiNote: 'The speaker says "asase no yɛ me dea".' });

    const fixed = await transcriber
      .patch(`${base}/segments/${back.id}`)
      .send({ version: back.version, layer: 'twi', text: 'Asase no yɛ me dea.' });
    expect(fixed.body.data.twiStatus).toBe('draft');
    await transcriber.post(`${base}/submit`).expect(200);
    const ok = await archivist.post(`${base}/review/approve-remaining`);
    expect(ok.body.meta.outcome).toBe('approved');
    expect(ok.body.data.status).toBe('translation');
    expect(ok.body.data.transcriptionApprovedAt).toBeTruthy();

    // Translation: only the English text can change now, by the translator.
    const segs = ok.body.data.segments;
    expect(
      (
        await translator
          .patch(`${base}/segments/${segs[0].id}`)
          .send({ version: segs[0].version, layer: 'english', speaker: 'X' })
      ).status,
    ).toBe(400);
    for (const [i, text] of ['Elders, you are welcome.', 'The land is mine.'].entries()) {
      const res = await translator
        .patch(`${base}/segments/${segs[i].id}`)
        .send({ version: segs[i].version, layer: 'english', text });
      expect(res.status).toBe(200);
    }
    await translator.post(`${base}/submit`).expect(200);
    const done = await head.post(`${base}/review/approve-remaining`);
    expect(done.body.data).toMatchObject({ status: 'completed' });
    expect(done.body.data.completedAt).toBeTruthy();

    const history = await head.get(`${base}/segments/${back.id}/revisions`);
    expect(history.body.data.map((h) => `${h.layer}:${h.action}`).reverse()).toEqual([
      'twi:create',
      'twi:edit',
      'twi:submit',
      'twi:return',
      'twi:edit',
      'twi:submit',
      'twi:approve',
      'english:edit',
      'english:submit',
      'english:approve',
    ]);

    const txt = await head.get(`${base}/transcript`).query({ layer: 'both' });
    expect(txt.status).toBe(200);
    expect(txt.headers['content-disposition']).toMatch(/attachment/);
    expect(txt.text).toContain('[0:00:12–0:00:30] Asokorehene:');
    expect(txt.text).toContain('English: The land is mine.');
    const srt = await head.get(`${base}/transcript`).query({ layer: 'english', format: 'srt' });
    expect(srt.text).toContain('00:00:00,000 --> 00:00:12,000\nElders, you are welcome.');
  });

  it('reports the backlog and the review queue', async () => {
    const r = await assigned();
    const base = `/api/v1/recordings/${r.id}`;
    await transcriber.post(`${base}/segments`).send({ startMs: 0, endMs: 4000, twiText: 'Ɛyɛ.' });
    await transcriber.post(`${base}/submit`).expect(200);
    const queue = await archivist.get('/api/v1/recordings').query({ queue: 'review' });
    expect(queue.body.data.map((x) => x.id)).toContain(r.id);
    expect(queue.body.data.find((x) => x.id === r.id).progress.twi.submitted).toBe(1);
    const own = await transcriber.get('/api/v1/recordings').query({ queue: 'review' });
    expect(own.body.data.map((x) => x.id)).not.toContain(r.id);

    const b = await head.get('/api/v1/recordings/backlog');
    expect(b.body.data.stages.transcription_review.recordings).toBeGreaterThan(0);
    const me = b.body.data.workload.find((w) => w.id === transcriber.user.id);
    expect(me.inReview).toBeGreaterThan(0);
  });
});
