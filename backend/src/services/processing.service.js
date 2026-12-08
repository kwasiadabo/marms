/**
 * Processing of uploaded scans, inside the API process (there is no separate worker or queue server).
 *
 * After a scan is uploaded it is processed in the background, at most PROCESSING_CONCURRENCY at a time:
 *
 * 1. The original is scanned for malware. An infected file is quarantined and never shown or processed further; if
 *    the scanner cannot be reached the file is marked as failed so it can be re-processed later.
 * 2. For an image, a viewing copy (JPEG, at most 2,400 pixels) and a thumbnail are made; browsers cannot display
 *    TIFF, so the viewing copy is what people see. For a PDF, the page count is read and the first page becomes the
 *    thumbnail when the pdftoppm tool is available.
 * 3. OCR reads the text (Tesseract) page by page; a PDF that already has a text layer uses it. The pages are stored
 *    for review (see ocrReview.service.js) and become searchable once someone approves them. When the item is in a
 *    digitisation batch, the batch's OCR language is used, and OCR is skipped if the batch switched it off.
 *
 * Originals are never changed. Files left in "processing" by a restart are picked up again when the API starts.
 *
 * @author Kwasi Adabo Boakye
 */

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { pipeline } from 'node:stream/promises';
import { randomUUID } from 'node:crypto';
import { env, isTest } from '../config/env.js';
import { logger } from '../config/logger.js';
import { models } from '../database/models/index.js';
import { storage, buildKey } from './storage/index.js';
import { scanFile } from '../integrations/clamav.js';
import { isRaster, imageMetadata, makeDerivatives } from '../integrations/imaging.js';
import { pdfInfo } from '../integrations/pdf.js';
import { runOcr } from '../integrations/ocr.js';
import { getSetting } from './settings.service.js';
import { audit } from './audit.service.js';
import { storeOcrRun } from './ocrReview.service.js';
import { ocrSettingsFor } from '../modules/digitisation/digitisation.service.js';
import { scanWorkflow, malwareWorkflow, scanOcrWorkflow } from '../workflows/scan.workflow.js';

const run = promisify(execFile);
const waiting = [];
const active = new Set();

/**
 * Copies a stored file to a private temporary file, because the image and OCR tools need a file path.
 *
 * @param {string} key Storage key.
 * @returns {Promise<string>} Path of the temporary copy; the caller deletes it.
 */
async function toTemp(key) {
  const tmp = path.join(os.tmpdir(), `marms-${randomUUID()}`);
  const { body } = await storage.get(key);
  await pipeline(body, fs.createWriteStream(tmp, { flags: 'wx', mode: 0o600 }));
  return tmp;
}

/**
 * Makes a small JPEG of a PDF's first page with pdftoppm. Returns null when the tool is not installed or the page
 * cannot be drawn, so the PDF is still usable without a thumbnail.
 *
 * @param {string} filePath Path of the PDF.
 * @returns {Promise<Buffer|null>}
 */
async function pdfThumbnail(filePath) {
  const base = path.join(os.tmpdir(), `thumb-${randomUUID()}`);
  try {
    await run('pdftoppm', ['-f', '1', '-l', '1', '-r', '50', '-jpeg', '-singlefile', filePath, base], {
      timeout: 60_000,
    });
    return await fsp.readFile(`${base}.jpg`);
  } catch {
    return null;
  } finally {
    await fsp.rm(`${base}.jpg`, { force: true });
  }
}

/**
 * Processes one scan: malware scan, viewing copy and thumbnail, then OCR. The outcome is saved on the file and
 * every failure is recorded as a message the staff can read, never thrown.
 *
 * @param {string} fileId Identifier of the ItemFile.
 * @returns {Promise<void>}
 */
export async function processFile(fileId) {
  const file = await models.ItemFile.findByPk(fileId);
  if (!file || file.deletedAt || !scanWorkflow.can(file.status, 'process')) return;
  await file.update({ status: scanWorkflow.next(file.status, 'process'), processingError: null });
  let tmp;
  try {
    tmp = await toTemp(file.storageKey);
    const scan = await scanFile(tmp);
    if (scan.status === 'infected') {
      await file.update({
        status: scanWorkflow.next(file.status, 'quarantined'),
        malwareStatus: malwareWorkflow.next(file.malwareStatus, 'infected'),
        processingError: `Malware: ${scan.signature}`,
      });
      await audit({
        action: 'file.quarantined',
        actorType: 'system',
        resourceType: 'ItemFile',
        resourceId: file.id,
        metadata: { itemId: file.itemId, signature: scan.signature },
      });
      return;
    }
    if (scan.status === 'error') {
      await file.update({ malwareStatus: malwareWorkflow.next(file.malwareStatus, 'error') });
      throw new Error(`The malware scanner could not be reached (${scan.error}). Try again.`);
    }
    const changes = { malwareStatus: malwareWorkflow.next(file.malwareStatus, scan.status) };

    if (isRaster(file.mediaType)) {
      const meta = await imageMetadata(tmp);
      const { access, thumbnail } = await makeDerivatives(tmp);
      const accessKey = buildKey('views', `${file.id}.jpg`);
      const thumbnailKey = buildKey('thumbnails', `${file.id}.jpg`);
      await storage.put(accessKey, access.buffer);
      await storage.put(thumbnailKey, thumbnail.buffer);
      Object.assign(changes, {
        width: meta.width,
        height: meta.height,
        pageCount: meta.pages,
        accessKey,
        thumbnailKey,
      });
    } else if (file.mediaType === 'application/pdf') {
      const info = await pdfInfo(tmp);
      changes.pageCount = info.pageCount ?? null;
      const thumb = await pdfThumbnail(tmp);
      if (thumb) {
        changes.thumbnailKey = buildKey('thumbnails', `${file.id}.jpg`);
        await storage.put(changes.thumbnailKey, thumb);
      }
    }

    const batchOcr = await ocrSettingsFor(file.itemId);
    let ocrResult = null;
    if (env.OCR_ENABLED && batchOcr.enabled) {
      await file.update({ ...changes, ocrStatus: scanOcrWorkflow.next(file.ocrStatus, 'begin') });
      try {
        const [language] = await getSetting('ocr.languages');
        const result = await runOcr(tmp, file.mediaType, batchOcr.language || language || 'eng');
        const pages = result.pages || [];
        const scored = pages.filter((p) => typeof p.confidence === 'number');
        ocrResult = result;
        Object.assign(changes, {
          ocrStatus: scanOcrWorkflow.next(file.ocrStatus, 'succeeded'),
          ocrConfidence: scored.length ? scored.reduce((n, p) => n + p.confidence, 0) / scored.length : null,
          // The version usually already names the engine ("tesseract 5.5.0"); otherwise combine them.
          ocrEngine: (result.engineVersion?.toLowerCase().startsWith(result.engine)
            ? result.engineVersion
            : [result.engine, result.engineVersion].filter(Boolean).join(' ')
          ).slice(0, 120),
        });
      } catch (err) {
        Object.assign(changes, {
          ocrStatus: scanOcrWorkflow.next(file.ocrStatus, 'failed'),
          processingError: `OCR failed: ${err.message}`.slice(0, 2000),
        });
      }
    } else {
      changes.ocrStatus = scanOcrWorkflow.next(file.ocrStatus, 'switched_off');
    }
    await file.update({ ...changes, status: scanWorkflow.next(file.status, 'processed') });
    if (ocrResult) await storeOcrRun(file, ocrResult);
  } catch (err) {
    logger.warn({ err: err.message, fileId }, 'Scan processing failed');
    // A scan already marked ready stays ready (the failure came after, while storing its OCR pages).
    if (scanWorkflow.can(file.status, 'failed'))
      await file.update({
        status: scanWorkflow.next(file.status, 'failed'),
        processingError: err.message.slice(0, 2000),
      });
  } finally {
    if (tmp) await fsp.rm(tmp, { force: true });
  }
}

/**
 * Reads a scan's text again with OCR, as a new run whose pages wait for review; earlier runs are kept. Used when the
 * first reading was poor or the language was wrong. The scan must be processed and clean.
 *
 * @param {string} fileId Identifier of the ItemFile.
 * @param {{ language?: string }} [options] Tesseract language code; by default the batch's or the library's.
 * @returns {Promise<void>}
 */
export async function rerunOcr(fileId, { language } = {}) {
  const file = await models.ItemFile.findByPk(fileId);
  if (!file || file.deletedAt || file.status !== 'ready' || !scanOcrWorkflow.can(file.ocrStatus, 'rerun')) return;
  await file.update({ ocrStatus: scanOcrWorkflow.next(file.ocrStatus, 'rerun'), processingError: null });
  let tmp;
  try {
    tmp = await toTemp(file.storageKey);
    const batchOcr = await ocrSettingsFor(file.itemId);
    const [fallback] = await getSetting('ocr.languages');
    const result = await runOcr(tmp, file.mediaType, language || batchOcr.language || fallback || 'eng');
    const scored = (result.pages || []).filter((p) => typeof p.confidence === 'number');
    await file.update({
      ocrStatus: scanOcrWorkflow.next(file.ocrStatus, 'succeeded'),
      ocrConfidence: scored.length ? scored.reduce((n, p) => n + p.confidence, 0) / scored.length : null,
      ocrEngine: [result.engine, result.engineVersion].filter(Boolean).join(' ').slice(0, 120),
    });
    await storeOcrRun(file, result);
  } catch (err) {
    logger.warn({ err: err.message, fileId }, 'OCR re-run failed');
    await file.update({
      ocrStatus: scanOcrWorkflow.next(file.ocrStatus, 'failed'),
      processingError: `OCR failed: ${err.message}`.slice(0, 2000),
    });
  } finally {
    if (tmp) await fsp.rm(tmp, { force: true });
  }
}

/**
 * Queues an OCR re-run in the background (straight away in the automated tests).
 *
 * @param {string} fileId Identifier of the ItemFile.
 * @param {{ language?: string }} [options]
 * @returns {Promise<void>}
 */
export async function queueOcrRerun(fileId, options) {
  if (isTest) return rerunOcr(fileId, options);
  setImmediate(() =>
    rerunOcr(fileId, options).catch((err) => logger.error({ err: err.message, fileId }, 'OCR re-run crashed')),
  );
}

/**
 * Starts waiting work while there is spare capacity.
 */
function pump() {
  while (active.size < env.PROCESSING_CONCURRENCY && waiting.length) {
    const id = waiting.shift();
    active.add(id);
    processFile(id)
      .catch((err) => logger.error({ err: err.message, fileId: id }, 'Scan processing crashed'))
      .finally(() => {
        active.delete(id);
        pump();
      });
  }
}

/**
 * Adds scans to the processing queue. In the automated tests the scans are processed straight away instead, so a
 * test can check the result as soon as the request returns.
 *
 * @param {string[]} fileIds Identifiers of ItemFiles.
 * @returns {Promise<void>}
 */
export async function enqueueFiles(fileIds) {
  if (isTest) {
    for (const id of fileIds) await processFile(id);
    return;
  }
  for (const id of fileIds) if (!waiting.includes(id) && !active.has(id)) waiting.push(id);
  pump();
}

/**
 * Picks up work the API was doing when it stopped. Called once when the API starts.
 *
 * - Scans left in "processing" are queued again from the start.
 * - A processed scan whose OCR was being read again is left with OCR "running", which would refuse every later
 *   attempt to run it again. Its reading is recorded as interrupted (failed), so it can simply be run again.
 *
 * @returns {Promise<number>} How many scans were queued.
 */
export async function resumeUnfinished() {
  const interrupted = scanOcrWorkflow.transitions.interrupted;
  await models.ItemFile.update(
    {
      ocrStatus: interrupted.to,
      processingError: 'The OCR reading was interrupted when the system restarted. Run OCR again.',
    },
    { where: { status: 'ready', ocrStatus: interrupted.from, deletedAt: null } },
  );
  const rows = await models.ItemFile.findAll({
    where: { status: 'processing', deletedAt: null },
    attributes: ['id'],
    order: [['createdAt', 'ASC']],
  });
  await enqueueFiles(rows.map((r) => r.id));
  return rows.length;
}

/**
 * Reports the processing queue and scans that need attention, for the System health page.
 *
 * @returns {Promise<{ running: number, waiting: number, failed: number, quarantined: number }>}
 */
export async function processingStatus() {
  const [failed, quarantined] = await Promise.all([
    models.ItemFile.count({ where: { status: 'failed', deletedAt: null } }),
    models.ItemFile.count({ where: { status: 'quarantined', deletedAt: null } }),
  ]);
  return { running: active.size, waiting: waiting.length, failed, quarantined };
}
