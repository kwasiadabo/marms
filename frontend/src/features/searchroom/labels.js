/**
 * Words used for the search room and the Cashier: searcher categories, identity documents, tickets and passes,
 * productions, conditions at the desk, payment purposes and MoMo networks.
 *
 * @author Kwasi Adabo Boakye
 */

export const SEARCHER_CATEGORIES = {
  ghanaian: 'Ghanaian',
  non_ghanaian: 'Non-Ghanaian',
  ghanaian_student: 'Ghanaian student',
  non_ghanaian_student: 'Non-Ghanaian student',
};

export const ID_TYPES = {
  ghana_card: 'Ghana Card',
  passport: 'Passport',
  student_id: 'Student ID',
  drivers_licence: "Driver's licence",
  voter_id: "Voter's ID",
  other: 'Other',
};

export const SEARCHER_STATUS = {
  pending: 'Awaiting approval',
  approved: 'Approved',
  rejected: 'Not approved',
  suspended: 'Suspended',
};

export const TICKET_KINDS = { ticket: "Searcher's Ticket", pass: "Temporary Visitor's Pass" };
export const TICKET_KIND_HELP = {
  ticket: 'Valid for a year from today',
  pass: 'Valid for today only',
};
export const TICKET_STATUS = { awaiting_payment: 'Awaiting payment', active: 'Paid', cancelled: 'Cancelled' };

export const PRODUCTION_STATUS = {
  requested: 'Requested',
  awaiting_approval: "Awaiting the Archivist's approval",
  approved: 'Ready to fetch',
  refused: 'Refused',
  issued: 'At the seat',
  returned: 'Returned',
  cancelled: 'Cancelled',
};

export const CONDITIONS = {
  good: 'Good',
  fair: 'Fair',
  poor: 'Poor',
  fragile: 'Fragile',
  damaged: 'Damaged',
};

export const PAYMENT_PURPOSES = {
  searcher_ticket: "Searcher's Ticket",
  visitor_pass: "Temporary Visitor's Pass",
  copies: 'Copies',
  certification: 'Certification',
  research: 'Remote research',
  binding: 'Binding',
  other: 'Other',
};

export const PAYMENT_METHODS = { cash: 'Cash', momo: 'Mobile Money' };
export const MOMO_NETWORKS = { mtn: 'MTN MoMo', telecel: 'Telecel Cash', airteltigo: 'AirtelTigo Money' };

export const BINDING = {
  none: 'No binding',
  comb_small: 'Comb binding, small',
  comb_large: 'Comb binding, large',
  full: 'Full binding',
};

/** Ghana cedis, always with two decimals: GH¢100.00. */
export const cedis = (n) => `GH¢${Number(n || 0).toFixed(2)}`;

/** Today in Ghana (GMT), as YYYY-MM-DD. */
export const todayGh = () => new Date().toISOString().slice(0, 10);

/**
 * The fee for a ticket or pass for a searcher category, from the fees list.
 *
 * @param {object|null} fees The fees list ("fees.schedule").
 * @param {'ticket'|'pass'} kind Which.
 * @param {string} category Searcher category.
 * @returns {number|null}
 */
export const ticketFee = (fees, kind, category) =>
  fees?.[kind === 'ticket' ? 'searcherTicket' : 'visitorPass']?.[category] ?? null;

/**
 * The first day a record can be asked for: today, or tomorrow once today's last request time has passed.
 *
 * @param {string} lastRequestTime "HH:MM", Ghana time.
 * @returns {string} YYYY-MM-DD.
 */
export function firstRequestDay(lastRequestTime = '15:00') {
  const now = new Date();
  if (now.toISOString().slice(11, 16) < lastRequestTime) return todayGh();
  return new Date(now.getTime() + 86400_000).toISOString().slice(0, 10);
}
