/**
 * Validation schemas for requests from searchers: search-room visits, copies, certified copies (authentication),
 * research done by staff, and enquiries, and the staff decisions on them.
 *
 * @author Kwasi Adabo Boakye
 */

import { z } from 'zod';
import { uuid, optionalText } from '../../validators/common.js';
import { paginationSchema } from '../../utils/pagination.js';
import { REQUEST_TYPES, REQUEST_STATUSES } from '../../database/models/library.js';

const itemIds = z.array(uuid).min(1, 'Choose at least one record').max(20);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const pages = z.coerce.number().int().min(0).max(5000).default(0);
const binding = z.enum(['none', 'comb_small', 'comb_large', 'full']).default('none');

export const createRequestSchema = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('visit'),
      itemIds,
      preferredDate: day,
      preferredTime: z.enum(['morning', 'afternoon', 'any']).default('any'),
      purpose: z.string().trim().min(3, 'Tell us briefly what your research is about').max(1000),
      message: optionalText(4000),
    })
    .strict(),
  z
    .object({
      type: z.literal('copy'),
      itemIds,
      copyDetails: z.string().trim().min(3, 'Say which pages or parts you need').max(1000),
      copyFormat: z.enum(['pdf', 'jpeg']).default('pdf'),
      pagesA4: pages,
      pagesA3: pages,
      binding,
      purpose: z.string().trim().min(3, 'Tell us briefly what the copy is for').max(1000),
      message: optionalText(4000),
    })
    .strict(),
  z
    .object({
      type: z.literal('certification'),
      itemIds,
      copyDetails: z.string().trim().min(3, 'Say which documents or pages are to be certified').max(1000),
      pagesA4: pages,
      pagesA3: pages,
      purpose: z.string().trim().min(3, 'Tell us what the certified copy is for').max(1000),
      message: optionalText(4000),
    })
    .strict(),
  z
    .object({
      type: z.literal('research'),
      itemIds: z.array(uuid).max(20).default([]),
      subject: z.string().trim().min(3, 'Give your research request a subject').max(255),
      message: z.string().trim().min(10, 'Describe what you would like the archive to look for').max(4000),
      purpose: z.string().trim().min(3, 'Tell us what the research is for').max(1000),
    })
    .strict(),
  z
    .object({
      type: z.literal('enquiry'),
      itemIds: z.array(uuid).max(20).default([]),
      subject: z.string().trim().min(3, 'Give your enquiry a subject').max(255),
      message: z.string().trim().min(3, 'Write your question').max(4000),
    })
    .strict(),
]);

export const listRequestsQuery = paginationSchema.extend({
  type: z.enum(REQUEST_TYPES).optional(),
  status: z.enum(REQUEST_STATUSES).optional(),
  // Visits scheduled on one day, for the reading-room day list.
  scheduledOn: day.optional(),
});

export const approveSchema = z.object({
  scheduledFor: z.string().datetime({ offset: true }).optional(),
  response: optionalText(4000),
  // Research: the quote for the work. Copies and certification are priced from the fees list unless overridden.
  quoteAmount: z.coerce.number().min(0).max(1_000_000).optional(),
  quoteNote: optionalText(1000),
});
export const declineSchema = z.object({ response: z.string().trim().min(3, 'Give the reason').max(4000) });
export const completeSchema = z.object({ response: optionalText(4000) });
export const messageSchema = z.object({
  body: z.string().trim().min(1).max(4000),
  internal: z.boolean().default(false),
});
