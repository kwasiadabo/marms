/**
 * Words shown for the codes the API uses: item types, workflow stages, access levels, conditions, acquisition
 * methods and request types, kept in one place so every page says the same thing.
 *
 * @author Kwasi Adabo Boakye
 */

export const ITEM_TYPES = {
  book: 'Book',
  pamphlet: 'Pamphlet',
  manuscript: 'Manuscript',
  letter: 'Letter',
  photograph: 'Photograph',
  map: 'Map',
  newspaper: 'Newspaper',
  periodical: 'Periodical',
  poster: 'Poster',
  audio_visual: 'Audio-visual',
  other: 'Other',
};

export const ITEM_STATUSES = {
  registered: 'Registered',
  cataloguing: 'Cataloguing',
  digitisation: 'Digitisation',
  awaiting_approval: 'Awaiting approval',
  published: 'Published',
  withdrawn: 'Withdrawn',
};

export const ACCESS_LEVELS = {
  open: { label: 'Open', help: 'The description and the scans are on the public portal.' },
  description_only: {
    label: 'Description only',
    help: 'The description is public; people can ask for a copy or visit to see it.',
  },
  staff_only: { label: 'Staff only', help: 'Hidden from the public portal.' },
};

export const CONDITIONS = { good: 'Good', fair: 'Fair', poor: 'Poor', fragile: 'Fragile' };

export const ACQUISITION_METHODS = {
  purchase: 'Purchase',
  donation: 'Donation',
  deposit: 'Deposit',
  exchange: 'Exchange',
  transfer: 'Transfer from another collection',
  unknown: 'Unknown',
};

export const REQUEST_TYPES = { visit: 'Reading-room visit', copy: 'Copy or scan', enquiry: 'Enquiry' };

// What each workflow action is called on its button, and whether it asks for a note.
export const ITEM_ACTIONS = {
  send_to_digitisation: { label: 'Send for digitisation', tone: 'secondary' },
  cancel_digitisation: { label: 'Take out of digitisation', tone: 'ghost' },
  finish_digitisation: { label: 'Digitisation finished', tone: 'primary' },
  submit_for_approval: { label: 'Send for approval', tone: 'primary' },
  approve: { label: 'Approve and publish', tone: 'primary' },
  return: { label: 'Return for changes', tone: 'secondary', note: 'What needs changing?' },
  withdraw: { label: 'Withdraw from the portal', tone: 'danger', note: 'Why is it being withdrawn?' },
  discard: { label: 'Discard', tone: 'ghost', note: 'Why is this registration being discarded?' },
  reopen: { label: 'Reopen for cataloguing', tone: 'secondary' },
};

/**
 * Formats an item's dates for lists: the dates as written, or the year range.
 *
 * @param {{ dateExpression?: string, yearStart?: number, yearEnd?: number }} item The item.
 * @returns {string}
 */
export const itemDates = (item) =>
  item.dateExpression || [item.yearStart, item.yearEnd].filter(Boolean).join('–') || 'Undated';
