/**
 * The life of an uploaded scan (an ItemFile), as four small tables, one per field. They change independently: a scan
 * can be ready while its OCR runs again, and passes or fails quality review whatever its OCR says.
 *
 * Processing (`status`):      processing ─▶ ready / failed / quarantined;  failed ─▶ processing (re-process)
 * Malware scan (`malwareStatus`): pending ─▶ clean / skipped / infected / error;  error ─▶ any result when re-scanned
 * OCR (`ocrStatus`):          pending ─▶ running ─▶ succeeded / failed;  not_applicable when OCR is off;
 *                             succeeded / failed / not_applicable ─▶ running when read again;
 *                             running ─▶ failed when interrupted by a restart
 * Quality review (`qaStatus`):  not_reviewed ─▶ passed / failed, and again on a new review
 *
 * A quarantined scan is never processed again; it can only be removed. Removal itself (`deletedAt`) is not part of
 * these tables: any scan may be removed while its item's scans can still change.
 *
 * @author Kwasi Adabo Boakye
 */

import { defineMachine } from '../utils/stateMachine.js';
import { FILE_STATUSES, OCR_STATUSES, MALWARE_STATUSES, QA_FILE_STATUSES } from '../database/models/library.js';

export const scanWorkflow = defineMachine({
  name: 'scan',
  states: FILE_STATUSES,
  transitions: {
    // `processing` is also where a scan starts, and where one interrupted by a restart is picked up again.
    process: { from: ['processing', 'failed'], to: 'processing', system: true },
    reprocess: { from: ['failed'], to: 'processing' },
    processed: { from: ['processing'], to: 'ready', system: true },
    failed: { from: ['processing'], to: 'failed', system: true },
    quarantined: { from: ['processing'], to: 'quarantined', system: true },
  },
});

const SCANNABLE = ['pending', 'clean', 'skipped', 'error'];
export const malwareWorkflow = defineMachine({
  name: 'malware scan',
  states: MALWARE_STATUSES,
  transitions: {
    clean: { from: SCANNABLE, to: 'clean', system: true },
    skipped: { from: SCANNABLE, to: 'skipped', system: true },
    infected: { from: SCANNABLE, to: 'infected', system: true },
    error: { from: SCANNABLE, to: 'error', system: true },
  },
});

export const scanOcrWorkflow = defineMachine({
  name: 'OCR reading',
  states: OCR_STATUSES,
  transitions: {
    // As part of processing: a new scan, or one whose processing is retried or was interrupted.
    begin: { from: ['pending', 'running', 'succeeded', 'failed', 'not_applicable'], to: 'running', system: true },
    // Asked for on the OCR review screen.
    rerun: { from: ['succeeded', 'failed', 'not_applicable'], to: 'running' },
    succeeded: { from: ['running'], to: 'succeeded', system: true },
    failed: { from: ['running'], to: 'failed', system: true },
    interrupted: { from: ['running'], to: 'failed', system: true },
    switched_off: {
      from: ['pending', 'running', 'succeeded', 'failed', 'not_applicable'],
      to: 'not_applicable',
      system: true,
    },
  },
});

export const scanQaWorkflow = defineMachine({
  name: 'scan quality review',
  states: QA_FILE_STATUSES,
  transitions: {
    passed: { from: QA_FILE_STATUSES, to: 'passed', system: true },
    failed: { from: QA_FILE_STATUSES, to: 'failed', system: true },
  },
});
