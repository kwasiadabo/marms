/**
 * Models for safeguarding the records: the missing and misplaced register, stocktaking and condition notes.
 *
 * - MissingRecord: an entry in the register of records that cannot be found where they should be. "missing" means not
 *   found at all, "misplaced" found in the wrong place, and "mislabelled" found with the wrong reference on it. An entry
 *   is open until the record is found (or put back in its place) or the Senior Archivist writes it off. A record with
 *   an open entry cannot be asked for in the search room.
 * - Stocktake and StocktakeEntry: a check of a record group, class or location against the list of records that
 *   should be there. Each record is marked present, missing or found elsewhere; records found that belong somewhere
 *   else are added as unexpected. Completing the stocktake opens register entries for what is missing or misplaced.
 * - ConditionNote: the condition of a record noted at the search-room desk (issue and return), during a stocktake or
 *   at an inspection. The latest note sets the record's condition.
 *
 * @author Kwasi Adabo Boakye
 */

import { pk, fk, str, req, date, status, enumStr, bool } from './_helpers.js';
import { CONDITIONS_AT_DESK } from './searchroom.js';

export const MISSING_KINDS = ['missing', 'misplaced', 'mislabelled'];
export const MISSING_STATUSES = ['open', 'found', 'written_off'];
export const MISSING_SOURCES = ['stocktake', 'desk', 'report'];
export const STOCKTAKE_STATUSES = ['in_progress', 'completed', 'cancelled'];
export const STOCKTAKE_RESULTS = ['pending', 'present', 'missing', 'elsewhere', 'unexpected'];
export const CONDITION_SOURCES = ['issue', 'return', 'stocktake', 'inspection'];

/**
 * Defines the safeguarding models.
 *
 * @param {import('sequelize').Sequelize} sequelize Connection.
 * @returns {Record<string, import('sequelize').ModelStatic<any>>}
 */
export default function defineSafeguarding(sequelize) {
  const MissingRecord = sequelize.define(
    'MissingRecord',
    {
      id: pk(),
      number: req(40),
      itemId: fk(false),
      kind: status(MISSING_KINDS, 'missing'),
      status: status(MISSING_STATUSES, 'open'),
      source: status(MISSING_SOURCES, 'report'),
      stocktakeId: fk(),
      productionId: fk(),
      details: str(2000),
      lastSeen: str(500),
      foundAt: str(500),
      reportedById: fk(),
      reportedAt: date(),
      resolvedById: fk(),
      resolvedAt: date(),
      resolution: str(2000),
    },
    { indexes: [{ unique: true, fields: ['number'] }, { fields: ['itemId', 'status'] }, { fields: ['status'] }] },
  );

  const Stocktake = sequelize.define(
    'Stocktake',
    {
      id: pk(),
      number: req(40),
      title: req(255),
      unitId: fk(),
      classId: fk(),
      shelfId: fk(),
      status: status(STOCKTAKE_STATUSES, 'in_progress'),
      startedById: fk(),
      startedAt: date(),
      completedById: fk(),
      completedAt: date(),
      notes: str(2000),
    },
    { indexes: [{ unique: true, fields: ['number'] }, { fields: ['status'] }] },
  );

  const StocktakeEntry = sequelize.define(
    'StocktakeEntry',
    {
      id: pk(),
      stocktakeId: fk(false),
      itemId: fk(false),
      expected: bool(true),
      result: status(STOCKTAKE_RESULTS, 'pending'),
      condition: enumStr(CONDITIONS_AT_DESK),
      foundAt: str(500),
      note: str(1000),
      checkedById: fk(),
      checkedAt: date(),
    },
    { indexes: [{ unique: true, fields: ['stocktakeId', 'itemId'] }, { fields: ['itemId'] }] },
  );

  const ConditionNote = sequelize.define(
    'ConditionNote',
    {
      id: pk(),
      itemId: fk(false),
      condition: status(CONDITIONS_AT_DESK, 'good'),
      source: status(CONDITION_SOURCES, 'inspection'),
      notes: str(2000),
      productionId: fk(),
      stocktakeId: fk(),
      recordedById: fk(),
    },
    { indexes: [{ fields: ['itemId', 'createdAt'] }] },
  );

  return { MissingRecord, Stocktake, StocktakeEntry, ConditionNote };
}
