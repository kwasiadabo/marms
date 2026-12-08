/**
 * Words used for safeguarding the records: the missing register, stocktaking and condition notes.
 *
 * @author Kwasi Adabo Boakye
 */

export const MISSING_KINDS = { missing: 'Missing', misplaced: 'Misplaced', mislabelled: 'Mislabelled' };
export const MISSING_KIND_HELP = {
  missing: 'Not found anywhere',
  misplaced: 'Found, but not in its place',
  mislabelled: 'Found with the wrong reference on it',
};
export const MISSING_STATUS = { open: 'Open', found: 'Found', written_off: 'Written off' };
export const MISSING_SOURCES = { stocktake: 'Stocktake', desk: 'Search-room desk', report: 'Reported' };
export const STOCKTAKE_STATUS = { in_progress: 'In progress', completed: 'Completed', cancelled: 'Cancelled' };
export const STOCKTAKE_RESULTS = {
  pending: 'Not checked',
  present: 'Present',
  missing: 'Missing',
  elsewhere: 'Found elsewhere',
  unexpected: 'Belongs elsewhere',
};
export const CONDITION_SOURCES = {
  issue: 'Issued at the desk',
  return: 'Returned at the desk',
  stocktake: 'Stocktake',
  inspection: 'Inspection',
};
