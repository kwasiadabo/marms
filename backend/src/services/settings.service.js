/**
 * Institutional settings with built-in defaults.
 *
 * `DEFAULT_SETTINGS` lists every setting with its category, default value and description. The defaults are
 * reasonable starting points, not confirmed Manhyia Archives policy, and administrators should review them. Values
 * changed by administrators are stored in the database and take effect within 30 seconds through a small in-memory
 * cache.
 *
 * @author Kwasi Adabo Boakye
 */

import { models } from '../database/models/index.js';

export const DEFAULT_SETTINGS = {
  'institution.name': {
    category: 'institution',
    value: 'Manhyia Archives',
    description: 'Name of the archive shown on the portal, in emails and on documents.',
  },
  'institution.tagline': {
    category: 'institution',
    value: 'Manhyia Palace · Kumasi',
    description: 'Line shown beneath the name in the header.',
  },
  'institution.address': {
    category: 'institution',
    value: 'Manhyia Palace, Manhyia, Kumasi. Post: P. O. Box AS 477, Kumasi, Ghana',
    description: 'Postal or street address shown on the portal for visitors.',
  },
  'institution.byline': {
    category: 'institution',
    value:
      'Managed by the Institute of African Studies, University of Ghana, on behalf of the Asanteman and Kumasi Traditional Councils',
    description: 'Line shown in the portal footer and on documents saying who runs the archive.',
  },
  'institution.contactEmail': {
    category: 'institution',
    value: '',
    description: 'Email address the public can write to, shown on the portal (leave empty to hide it).',
  },
  'institution.timezone': {
    category: 'institution',
    value: 'Africa/Accra',
    description: 'IANA time zone for displaying dates and times (Ghana uses GMT, UTC+0, without daylight saving).',
  },
  'institution.referencePrefix': {
    category: 'institution',
    value: 'MA',
    description:
      'Prefix of the system number every record gets, for example MA/2026/0001 (the archival reference, such as MAG 1/6/23, is separate). Changing it affects new records only.',
  },
  'security.lockoutMaxAttempts': {
    category: 'security',
    value: 5,
    description: 'Failed sign-ins before the account is locked for a while.',
  },
  'security.lockoutMinutes': { category: 'security', value: 15, description: 'Lockout duration in minutes.' },
  'security.idleTimeoutMinutes': {
    category: 'security',
    value: 25,
    description: 'Minutes without activity before a signed-in staff searcher is signed out (0 = never).',
  },
  'security.publicRegistration': {
    category: 'security',
    value: true,
    description: 'Allow searchers to create an account on the portal.',
  },
  'workflow.separateApprover': {
    category: 'workflow',
    value: true,
    description: 'The person who sent a record for review cannot release it themselves.',
  },
  'readingRoom.openingHours': {
    category: 'readingRoom',
    value: 'Monday to Friday, 9:00 to 16:00, except public holidays',
    description: 'Search-room opening hours shown to searchers booking a visit.',
  },
  'readingRoom.maxItemsPerVisit': {
    category: 'readingRoom',
    value: 10,
    description: 'Most records a searcher can ask for in advance of one visit.',
  },
  'readingRoom.minNoticeDays': {
    category: 'readingRoom',
    value: 2,
    description: 'Fewest days ahead a visit can be booked, so staff can fetch the records.',
  },
  'fees.schedule': {
    category: 'fees',
    value: {
      searcherTicket: { ghanaian: 100, non_ghanaian: 200, ghanaian_student: 50, non_ghanaian_student: 100 },
      visitorPass: { ghanaian: 10, non_ghanaian: 20, ghanaian_student: 5, non_ghanaian_student: 10 },
      copyA4: 2,
      copyA3: 5,
      bindingCombSmall: 5,
      bindingCombLarge: 10,
      bindingFull: 25,
      authentication: 350,
    },
    description:
      "Fees in Ghana cedis: the Searcher's Ticket (a year) and Temporary Visitor's Pass (a day) by category of searcher, photocopies per page, binding (comb up to 20 pages, comb 21-50 pages, full) and authentication of documents. In force from 1 September 2022.",
  },
  'searchRoom.maxFilesOut': {
    category: 'searchRoom',
    value: 3,
    description: 'Most records a searcher may have at their seat at once.',
  },
  'searchRoom.lastRequestTime': {
    category: 'searchRoom',
    value: '15:00',
    description: 'No records are fetched from the repository after this time of day (HH:MM).',
  },
  'searchRoom.closingTime': {
    category: 'searchRoom',
    value: '16:00',
    description: 'Closing time of the search room (HH:MM); records still out after it are flagged.',
  },
  'copies.feesNotice': {
    category: 'copies',
    value:
      'Copies are provided for private study and research, with the approval of the Archivist, who may refuse a copy that would damage a record. Charges are set out in the fees list.',
    description: 'Notice shown to people requesting a copy or scan.',
  },
  'ocr.languages': {
    category: 'ocr',
    value: ['eng'],
    description: 'Tesseract language packs used for OCR (for example eng, fra).',
  },
  'ocr.lowConfidenceThreshold': {
    category: 'ocr',
    value: 75,
    description: 'Pages read with a confidence below this (0 to 100) are flagged for review.',
  },
  'privacy.registrationNotice': {
    category: 'privacy',
    value:
      'We collect only what is needed to manage your account, your requests and your visits to the search room. Requests and the decisions on them are recorded.',
    description: 'Privacy notice shown when searchers register. Replace with wording approved by the archive.',
  },
  'uploads.maxSizeMb': { category: 'uploads', value: 500, description: 'Largest single scan that can be uploaded.' },
};

const cache = new Map();
const TTL = 30_000;

/**
 * Returns the current value of a setting: the stored value if an administrator has set one, otherwise the default.
 *
 * Values are cached for 30 seconds. If the settings table cannot be read (for example while migrations are
 * running), the default is returned.
 *
 * @param {string} key Setting key, for example "workflow.separateApprover".
 * @returns {Promise<*>} The value, or undefined for an unknown key.
 */
export async function getSetting(key) {
  const hit = cache.get(key);
  if (hit && hit.at > Date.now() - TTL) return hit.value;
  let value = DEFAULT_SETTINGS[key]?.value;
  try {
    const row = await models.SystemSetting.findOne({ where: { key } });
    if (row) value = row.value;
  } catch {
    /* settings table unavailable (e.g. during migrations) – fall back to defaults */
  }
  cache.set(key, { value, at: Date.now() });
  return value;
}

/**
 * Empties the settings cache so a changed setting takes effect immediately in this process. Called after an
 * administrator saves a setting.
 */
export function clearSettingsCache() {
  cache.clear();
}
