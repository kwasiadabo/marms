/**
 * Models for audio-visual recordings and their transcription and translation: the Asantehene's request that the
 * cases recorded on video over the past twenty-five years be transcribed and translated for future reference.
 *
 * - Recording: the video or sound file of one record (an Item of the kind "recording"), with the date, the case or
 *   event, the parties and the place, its length, and who is assigned to transcribe and to translate it. It moves
 *   through a fixed sequence: waiting for a transcriber, transcription in Twi, review of the transcription,
 *   translation into English, review of the translation, and completed.
 * - RecordingSegment: one stretch of the recording between two times, with the speaker, the Twi transcription and the
 *   English translation. Each of the two texts has its own state (draft, submitted, approved or returned with a
 *   note), so a reviewer can approve the segments that are right and return only those that need work.
 * - SegmentRevision: every change to a segment's text and every review decision, kept as in OCR review, so earlier
 *   wording can always be seen.
 *
 * @author Kwasi Adabo Boakye
 */

import { pk, fk, str, text, int, big, date, dateOnly, status } from './_helpers.js';

export const RECORDING_STATUSES = [
  'awaiting_transcriber',
  'transcription',
  'transcription_review',
  'translation',
  'translation_review',
  'completed',
];
export const TEXT_STATUSES = ['draft', 'submitted', 'approved', 'returned'];
export const LAYERS = ['twi', 'english'];
export const REVISION_ACTIONS = ['create', 'edit', 'submit', 'approve', 'return', 'delete'];

/**
 * Defines the audio-visual models.
 *
 * @param {import('sequelize').Sequelize} sequelize Connection.
 * @returns {Record<string, import('sequelize').ModelStatic<any>>}
 */
export default function defineAudiovisual(sequelize) {
  const Recording = sequelize.define(
    'Recording',
    {
      id: pk(),
      itemId: fk(false),
      status: status(RECORDING_STATUSES, 'awaiting_transcriber'),
      recordedOn: dateOnly(),
      // The case or event recorded, such as "Arbitration: Asokore stool lands" or "Akwasidae durbar".
      event: str(500),
      parties: str(1000),
      place: str(255),
      language: str(100, { defaultValue: 'Twi' }),
      durationSeconds: int(),
      // The media file. Kept as uploaded; browsers play MP4, WebM, MP3, M4A, WAV and Ogg directly.
      originalFilename: str(500),
      mediaType: str(150),
      sizeBytes: big(),
      sha256: str(64),
      storageKey: str(600),
      // clean or skipped (scanner switched off, or the file is larger than the scanner accepts).
      malwareStatus: str(40),
      uploadedById: fk(),
      uploadedAt: date(),
      transcriberId: fk(),
      translatorId: fk(),
      assignedById: fk(),
      transcriptionSubmittedAt: date(),
      transcriptionApprovedAt: date(),
      translationSubmittedAt: date(),
      completedAt: date(),
      notes: str(2000),
    },
    {
      version: true,
      indexes: [
        { unique: true, fields: ['itemId'] },
        { fields: ['status'] },
        { fields: ['transcriberId'] },
        { fields: ['translatorId'] },
      ],
    },
  );

  const RecordingSegment = sequelize.define(
    'RecordingSegment',
    {
      id: pk(),
      recordingId: fk(false),
      startMs: int(0),
      endMs: int(0),
      speaker: str(255),
      twiText: text(),
      twiStatus: status(TEXT_STATUSES, 'draft'),
      twiNote: str(2000),
      twiEditedById: fk(),
      englishText: text(),
      englishStatus: status(TEXT_STATUSES, 'draft'),
      englishNote: str(2000),
      englishEditedById: fk(),
    },
    // A removed segment is kept (with its revisions) but no longer shown: `paranoid` sets deletedAt instead.
    { version: true, paranoid: true, indexes: [{ fields: ['recordingId', 'startMs'] }] },
  );

  const SegmentRevision = sequelize.define(
    'SegmentRevision',
    {
      id: pk(),
      segmentId: fk(false),
      recordingId: fk(false),
      layer: status(LAYERS, 'twi'),
      action: status(REVISION_ACTIONS, 'edit'),
      text: text(),
      speaker: str(255),
      startMs: int(),
      endMs: int(),
      note: str(2000),
      userId: fk(),
    },
    { updatedAt: false, indexes: [{ fields: ['segmentId', 'createdAt'] }, { fields: ['recordingId'] }] },
  );

  return { Recording, RecordingSegment, SegmentRevision };
}
