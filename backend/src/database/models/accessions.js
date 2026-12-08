/**
 * Models for accessions: what the Manhyia Archives receives, from whom, and what became of it. Ported from UG-ARMS.
 *
 * - DepositingBody: an office or person that transfers or gives records to the archives, such as the Kumasi
 *   Traditional Council, the Asanteman Council or the Asantehene's Private Secretary's Office, with the record group
 *   its records usually go into. The depositing bodies are not users of the system: archives staff record their
 *   transfers for them.
 * - Accession: one transfer, donation, deposit or purchase as it arrived, with its number (ACC/2026/0001), the body
 *   or person it came from, the authority for it (a transfer letter, a council minute or a deed of gift), its extent
 *   and condition. It is recorded as a draft, submitted to the Senior Archivist, who approves it (deciding line by
 *   line what is taken into custody), queries it back or rejects it, and is closed once every accepted line has
 *   become a record in the catalogue. A quarantined accession (mould, insects) cannot be approved.
 * - AccessionItem: one line of what was received: a file, volume, bundle or box, with the depositor's own box number
 *   and former reference. Accepted lines become records (Items) placed in a class.
 * - AccessionDocument: a supporting document, such as the transfer letter, a deed of gift or the depositor's list.
 *   Documents are checked for malware before they are kept.
 *
 * @author Kwasi Adabo Boakye
 */

import { pk, fk, str, req, text, bool, int, big, date, dateOnly, status, enumStr, json } from './_helpers.js';

export const BODY_KINDS = ['council', 'palace_office', 'court', 'family', 'individual', 'institution', 'other'];
export const ACCESSION_METHODS = ['transfer', 'donation', 'deposit', 'purchase'];
export const ACCESSION_STATUSES = ['draft', 'submitted', 'queried', 'approved', 'rejected', 'closed'];
export const LINE_STATUSES = ['pending', 'accepted', 'rejected'];
export const DOCUMENT_TYPES = ['transfer_letter', 'deed_of_gift', 'deposit_agreement', 'list', 'minute', 'other'];

/**
 * Defines the accession models.
 *
 * @param {import('sequelize').Sequelize} sequelize Connection.
 * @returns {Record<string, import('sequelize').ModelStatic<any>>}
 */
export default function defineAccessions(sequelize) {
  const DepositingBody = sequelize.define(
    'DepositingBody',
    {
      id: pk(),
      name: req(255),
      kind: status(BODY_KINDS, 'council'),
      // The record group its records usually go into, offered first when they are arranged.
      unitId: fk(),
      contactPerson: str(200),
      phone: str(40),
      email: str(320),
      address: str(500),
      notes: str(2000),
      active: bool(true),
    },
    { tableName: 'DepositingBodies', indexes: [{ unique: true, fields: ['name'] }] },
  );

  const Accession = sequelize.define(
    'Accession',
    {
      id: pk(),
      number: req(40),
      title: req(500),
      method: status(ACCESSION_METHODS, 'transfer'),
      status: status(ACCESSION_STATUSES, 'draft'),
      depositingBodyId: fk(),
      // A donor or depositor who is not on the list of depositing bodies, such as a family or a private person.
      donorName: str(255),
      contactPerson: str(200),
      contactPhone: str(40),
      receivedDate: dateOnly(),
      receivedById: fk(),
      // The transfer letter, council minute, deed of gift or agreement that allows the archives to hold it.
      authority: str(1000),
      extent: str(500),
      quantity: int(),
      dateRange: str(60),
      physicalCondition: text(),
      provenance: text(),
      rightsStatement: str(1000),
      accessConditions: str(2000),
      // The record group the material is expected to go into.
      unitId: fk(),
      notes: text(),
      missingInformation: json('missingInformation', []),
      isQuarantined: bool(false),
      quarantineReason: str(1000),
      createdById: fk(),
      submittedById: fk(),
      submittedAt: date(),
      decidedById: fk(),
      decidedAt: date(),
      decisionNote: str(2000),
      // Set the first time the acknowledgement is printed.
      receiptIssuedAt: date(),
      closedAt: date(),
    },
    {
      version: true,
      indexes: [
        { unique: true, fields: ['number'] },
        { fields: ['status'] },
        { fields: ['depositingBodyId'] },
        { fields: ['receivedDate'] },
      ],
    },
  );

  const AccessionItem = sequelize.define(
    'AccessionItem',
    {
      id: pk(),
      accessionId: fk(false),
      lineNumber: int(1),
      description: req(1000),
      // The depositor's own box or bundle number and reference, as written on the material.
      boxNumber: str(60),
      formerReference: str(120),
      dateRange: str(60),
      quantity: int(1),
      condition: str(255),
      status: status(LINE_STATUSES, 'pending'),
      // The record made from this line, or the existing record it was added to.
      itemId: fk(),
    },
    { indexes: [{ fields: ['accessionId', 'lineNumber'] }, { fields: ['itemId'] }] },
  );

  const AccessionDocument = sequelize.define(
    'AccessionDocument',
    {
      id: pk(),
      accessionId: fk(false),
      documentType: enumStr(DOCUMENT_TYPES),
      originalFilename: req(500),
      mediaType: str(150),
      sizeBytes: big(),
      sha256: str(64),
      storageKey: req(600),
      malwareStatus: status(['clean', 'skipped'], 'clean'),
      uploadedById: fk(),
    },
    { indexes: [{ fields: ['accessionId'] }] },
  );

  return { DepositingBody, Accession, AccessionItem, AccessionDocument };
}
