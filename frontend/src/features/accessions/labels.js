/**
 * Words used for accessions: methods, stages, kinds of depositing body and of supporting document.
 *
 * @author Kwasi Adabo Boakye
 */

export const ACCESSION_METHODS = {
  transfer: 'Transfer',
  donation: 'Donation',
  deposit: 'Deposit',
  purchase: 'Purchase',
};
export const ACCESSION_METHOD_HELP = {
  transfer: 'Records sent by a council or office',
  donation: 'Papers given by a family or person',
  deposit: 'Lent for safe keeping, still owned by the depositor',
  purchase: 'Bought by the archives',
};
export const ACCESSION_STATUS = {
  draft: 'Draft',
  submitted: 'To approve',
  queried: 'Queried',
  approved: 'Approved',
  rejected: 'Rejected',
  closed: 'Closed',
};
export const ACCESSION_ACTIONS = {
  submit: { label: 'Submit for approval', tone: 'primary' },
  recall: { label: 'Recall', tone: 'secondary' },
  approve: { label: 'Approve', tone: 'primary' },
  query: { label: 'Query back', tone: 'secondary' },
  reject: { label: 'Reject', tone: 'danger' },
  close: { label: 'Close accession', tone: 'primary' },
};
export const LINE_STATUS = { pending: 'Not decided', accepted: 'Accepted', rejected: 'Refused' };
export const BODY_KINDS = {
  council: 'Traditional council',
  palace_office: "Asantehene's office",
  court: 'Court',
  family: 'Family',
  individual: 'Individual',
  institution: 'Institution',
  other: 'Other',
};
export const DOCUMENT_TYPES = {
  transfer_letter: 'Transfer letter',
  deed_of_gift: 'Deed of gift',
  deposit_agreement: 'Deposit agreement',
  list: "Depositor's list",
  minute: 'Council minute',
  other: 'Other',
};
