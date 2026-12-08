/**
 * The accession workflow, ported from UG-ARMS:
 *
 *   draft ─▶ submitted ─▶ approved ─▶ closed
 *     ▲          │  └──▶ rejected
 *     └─ queried ◀┘
 *
 * The Archivist records what arrived as a draft and submits it once it is complete. The Senior Archivist approves it
 * (deciding line by line what is taken into custody), queries it back with a note of what to put right, or rejects
 * it. The Archivist can recall a submitted accession to correct it before a decision. An approved accession is closed
 * once every accepted line has become a record in the catalogue. No one decides on an accession they recorded or
 * submitted.
 *
 * @author Kwasi Adabo Boakye
 */

import { defineMachine } from '../utils/stateMachine.js';
import { ACCESSION_STATUSES } from '../database/models/accessions.js';

export const accessionWorkflow = defineMachine({
  name: 'accession',
  states: ACCESSION_STATUSES,
  transitions: {
    submit: { from: ['draft', 'queried'], to: 'submitted', perm: 'accessions.create' },
    recall: { from: ['submitted'], to: 'draft', perm: 'accessions.create' },
    approve: { from: ['submitted'], to: 'approved', perm: 'accessions.approve', decision: true },
    query: { from: ['submitted'], to: 'queried', perm: 'accessions.approve', noteRequired: true, decision: true },
    reject: { from: ['submitted'], to: 'rejected', perm: 'accessions.approve', noteRequired: true, decision: true },
    close: { from: ['approved'], to: 'closed', perm: 'accessions.create' },
  },
});

// States in which the details and lines can be changed.
export const EDITABLE = ['draft', 'queried'];
