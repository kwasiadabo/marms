/**
 * Validation schemas for requests from the public: reading-room visits, copies or scans, and enquiries, and the
 * staff decisions on them.
 *
 * @author Kwasi Adabo Boakye
 */

import { z } from 'zod';
import { uuid, optionalText } from '../../validators/common.js';
import { paginationSchema } from '../../utils/pagination.js';
import { REQUEST_TYPES, REQUEST_STATUSES } from '../../database/models/library.js';

const itemIds = z.array(uuid).min(1, 'Choose at least one record').max(20);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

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
      purpose: z.string().trim().min(3, 'Tell us briefly what the copy is for').max(1000),
      message: optionalText(4000),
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
});
export const declineSchema = z.object({ response: z.string().trim().min(3, 'Give the reason').max(4000) });
export const completeSchema = z.object({ response: optionalText(4000) });
export const messageSchema = z.object({
  body: z.string().trim().min(1).max(4000),
  internal: z.boolean().default(false),
});
