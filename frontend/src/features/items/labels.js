/**
 * Words shown for the codes the API uses: kinds of record, workflow stages, access levels, conditions, acquisition
 * methods and request types, kept in one place so every page says the same thing.
 *
 * @author Kwasi Adabo Boakye
 */

export const ITEM_TYPES = {
  file: 'File',
  volume: 'Volume',
  court_docket: 'Court docket',
  record_book: 'Court record book',
  minute_book: 'Minute book',
  correspondence: 'Correspondence',
  stool_history: 'Stool history',
  account_book: 'Account book',
  report: 'Report',
  map_plan: 'Map or plan',
  photograph: 'Photograph',
  publication: 'Government publication',
  newspaper: 'Newspaper',
  recording: 'Audio-visual recording',
  other: 'Other',
};

// Kinds of record that are court cases, and those that are stool histories: they get their own fields.
export const COURT_TYPES = ['court_docket', 'record_book'];
export const STOOL_TYPES = ['stool_history'];

export const ITEM_STATUSES = {
  registered: 'Received',
  cataloguing: 'Being described',
  digitisation: 'Digitisation',
  awaiting_approval: 'Awaiting review',
  published: 'Available',
  withdrawn: 'Withdrawn',
};

export const ACCESS_LEVELS = {
  open: {
    label: 'Open',
    help: 'Described in the finding aids, produced in the search room, and its digitised images are shown to registered searchers.',
  },
  closed: {
    label: 'Closed',
    help: 'Under the thirty-year rule: described in the finding aids, but not produced or shown until the date below.',
  },
  restricted: {
    label: 'Restricted',
    help: "Described in the finding aids; each production or viewing needs the Archivist's approval.",
  },
  staff_only: { label: 'Staff only', help: 'Not in the public finding aids at all.' },
};

export const CASE_NATURES = {
  land: 'Land',
  cocoa_farm: 'Cocoa farm',
  debt: 'Debt',
  trespass: 'Trespass',
  inheritance: 'Inheritance',
  marriage: 'Marriage',
  adultery: 'Adultery',
  defamation: 'Defamation',
  chieftaincy: 'Chieftaincy',
  stool_property: 'Stool property',
  assault: 'Assault',
  other: 'Other',
};

export const CONDITIONS = { good: 'Good', fair: 'Fair', poor: 'Poor', fragile: 'Fragile' };

export const ACQUISITION_METHODS = {
  purchase: 'Purchase',
  donation: 'Donation',
  deposit: 'Deposit',
  exchange: 'Exchange',
  transfer: 'Transfer from a council or office',
  unknown: 'Unknown',
};

export const REQUEST_TYPES = {
  visit: 'Search-room visit',
  copy: 'Copies',
  certification: 'Certified copy',
  research: 'Remote research',
  enquiry: 'Enquiry',
};

// What each workflow action is called on its button, and whether it asks for a note.
export const ITEM_ACTIONS = {
  send_to_digitisation: { label: 'Send for digitisation', tone: 'secondary' },
  cancel_digitisation: { label: 'Take out of digitisation', tone: 'ghost' },
  finish_digitisation: { label: 'Digitisation finished', tone: 'primary' },
  submit_for_approval: { label: 'Send for review', tone: 'primary' },
  approve: { label: 'Release into the finding aids', tone: 'primary' },
  return: { label: 'Return for changes', tone: 'secondary', note: 'What needs changing?' },
  withdraw: { label: 'Withdraw from the finding aids', tone: 'danger', note: 'Why is it being withdrawn?' },
  discard: { label: 'Discard', tone: 'ghost', note: 'Why is this registration being discarded?' },
  reopen: { label: 'Reopen for description', tone: 'secondary' },
};

/**
 * Formats an item's dates for lists: the dates as written, or the year range.
 *
 * @param {{ dateExpression?: string, yearStart?: number, yearEnd?: number }} item The item.
 * @returns {string}
 */
export const itemDates = (item) =>
  item.dateExpression || [item.yearStart, item.yearEnd].filter(Boolean).join('–') || 'Undated';
