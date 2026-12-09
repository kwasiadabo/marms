/**
 * Validation schemas for library items: registering, cataloguing, workflow actions and staff searches.
 *
 * Registration asks only for what is needed to identify a newly arrived item; the rest of the description is added
 * while cataloguing. Years are checked as plausible four-digit years, and an end year cannot come before the start.
 *
 * @author Kwasi Adabo Boakye
 */

import { z } from 'zod';
import { optionalText, requiredText, isoDate, boolish, uuid } from '../../validators/common.js';
import { paginationSchema } from '../../utils/pagination.js';
import {
  ITEM_TYPES,
  ITEM_STATUSES,
  ACCESS_LEVELS,
  ACQUISITION_METHODS,
  CONDITIONS,
  CASE_NATURES,
} from '../../database/models/library.js';

const thisYear = new Date().getUTCFullYear();
const year = z.coerce
  .number()
  .int()
  .min(1000, 'Use a four-digit year')
  .max(thisYear + 1, 'The year cannot be in the future')
  .optional()
  .nullable()
  .or(z.literal('').transform(() => null));

/**
 * Makes an enumeration field optional, treating an empty choice as no value.
 *
 * @param {string[]} values Allowed values.
 * @returns {import('zod').ZodType<string|null|undefined>}
 */
const optionalChoice = (values) =>
  z
    .enum(values)
    .optional()
    .nullable()
    .or(z.literal('').transform(() => null));

const catalogueFields = {
  itemType: z.enum(ITEM_TYPES),
  title: requiredText(1000),
  creator: optionalText(500),
  publisher: optionalText(500),
  placeOfPublication: optionalText(255),
  dateExpression: optionalText(255),
  yearStart: year,
  yearEnd: year,
  language: optionalText(100),
  subjects: z.array(z.string().trim().min(1).max(120)).max(30).optional(),
  description: optionalText(20000),
  extent: optionalText(255),
  condition: optionalChoice(CONDITIONS),
  callNumber: optionalText(120),
  shelfId: uuid
    .optional()
    .nullable()
    .or(z.literal('').transform(() => null)),
  unitId: uuid
    .optional()
    .nullable()
    .or(z.literal('').transform(() => null)),
  classId: uuid
    .optional()
    .nullable()
    .or(z.literal('').transform(() => null)),
  archivalReference: optionalText(60),
  identifier: optionalText(120),
  volumes: z.coerce
    .number()
    .int()
    .min(0)
    .max(100000)
    .optional()
    .nullable()
    .or(z.literal('').transform(() => null)),
  remarks: optionalText(2000),
  closedUntil: isoDate,
  court: optionalText(60),
  caseNumber: optionalText(60),
  plaintiff: optionalText(500),
  defendant: optionalText(500),
  caseNature: optionalChoice(CASE_NATURES),
  stool: optionalText(255),
  division: optionalText(255),
  informant: optionalText(255),
  recorder: optionalText(255),
  acquisitionMethod: optionalChoice(ACQUISITION_METHODS),
  acquiredFrom: optionalText(255),
  acquisitionDate: isoDate,
  acquisitionNote: optionalText(2000),
  rightsStatement: optionalText(1000),
  accessLevel: z.enum(ACCESS_LEVELS),
  copiesAllowed: z.boolean(),
  needsDigitisation: z.boolean(),
  internalNotes: optionalText(4000),
};

/**
 * Rejects an end year earlier than the start year.
 *
 * @param {{ yearStart?: number|null, yearEnd?: number|null }} v The values.
 * @returns {boolean}
 */
const yearsInOrder = (v) => !v.yearStart || !v.yearEnd || v.yearEnd >= v.yearStart;
const yearsMessage = { message: 'The end year cannot be before the start year', path: ['yearEnd'] };

// Registering a newly arrived item: identification, where it came from and where it is shelved.
export const registerSchema = z
  .object({
    ...catalogueFields,
    // Left out, the thirty-year rule decides: closed while the record is under thirty years old, otherwise open.
    accessLevel: catalogueFields.accessLevel.optional(),
    copiesAllowed: catalogueFields.copiesAllowed.default(true),
    needsDigitisation: catalogueFields.needsDigitisation.default(false),
  })
  .strict()
  .refine(yearsInOrder, yearsMessage);

// Cataloguing: any field may be changed; `version` guards against overwriting someone else's changes.
export const updateSchema = z
  .object({
    ...Object.fromEntries(Object.entries(catalogueFields).map(([k, v]) => [k, v.optional()])),
    version: z.number().int().min(0),
  })
  .strict()
  .refine(yearsInOrder, yearsMessage);

export { ITEM_ACTIONS } from '../../workflows/item.workflow.js';
import { ITEM_ACTIONS } from '../../workflows/item.workflow.js';

export const transitionSchema = z.object({
  action: z.enum(ITEM_ACTIONS),
  note: z.string().trim().max(2000).optional(),
});

export const listQuery = paginationSchema.extend({
  status: z.enum(ITEM_STATUSES).optional(),
  itemType: z.enum(ITEM_TYPES).optional(),
  accessLevel: z.enum(ACCESS_LEVELS).optional(),
  needsDigitisation: boolish.optional(),
  shelfId: uuid.optional(),
  unitId: uuid.optional(),
  classId: uuid.optional(),
  accessionId: uuid.optional(),
});

export const fileUpdateSchema = z
  .object({
    label: optionalText(255),
  })
  .strict();

export const fileOrderSchema = z.object({ fileIds: z.array(z.string().uuid()).min(1).max(2000) });
