/**
 * Words and helpers for recordings: stages, text states and times.
 *
 * @author Kwasi Adabo Boakye
 */

export const RECORDING_STATUS = {
  awaiting_transcriber: 'Waiting for a transcriber',
  transcription: 'Being transcribed',
  transcription_review: 'Transcription in review',
  translation: 'Being translated',
  translation_review: 'Translation in review',
  completed: 'Completed',
};
export const RECORDING_TONE = {
  awaiting_transcriber: 'draft',
  transcription: 'in_progress',
  transcription_review: 'submitted',
  translation: 'in_progress',
  translation_review: 'submitted',
  completed: 'approved',
};
export const TEXT_STATUS = { draft: 'Draft', submitted: 'Submitted', approved: 'Approved', returned: 'Returned' };
export const LAYER_LABEL = { twi: 'Twi transcription', english: 'English translation' };
export const REVISION_ACTION = {
  create: 'Segment added',
  edit: 'Edited',
  submit: 'Submitted',
  approve: 'Approved',
  return: 'Returned',
  delete: 'Removed',
};

/**
 * Writes milliseconds as m:ss, or h:mm:ss from an hour.
 *
 * @param {number} ms Milliseconds.
 * @returns {string}
 */
export function clock(ms) {
  const t = Math.max(0, Math.floor((ms || 0) / 1000));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  const ss = String(s).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/**
 * Reads a time written as h:mm:ss, m:ss or seconds (with an optional fraction) into milliseconds.
 *
 * @param {string} text The time.
 * @returns {number|null} Milliseconds, or null when it cannot be read.
 */
export function parseClock(text) {
  const parts = String(text || '')
    .trim()
    .split(':');
  if (!parts[0] || parts.length > 3 || parts.some((p) => !/^\d+(\.\d+)?$/.test(p))) return null;
  const secs = parts.reduce((acc, p) => acc * 60 + Number(p), 0);
  return Math.round(secs * 1000);
}

/**
 * Writes a number of seconds as hours and minutes, such as "3 h 20 min".
 *
 * @param {number} seconds
 * @returns {string}
 */
export function hours(seconds) {
  const m = Math.round((seconds || 0) / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}
