/**
 * Page-level OCR text and its review (ported from UG-ARMS).
 *
 * OCR output is stored page by page (OcrPages), with a confidence value and a full revision history (OcrRevisions).
 * It is machine output, not an authoritative transcription, and it becomes searchable only after someone with
 * "ocr.review" approves it: the scan's `ocrText`, which search and the public text view read, holds only the
 * approved pages of the scan's latest OCR run. Re-running OCR starts a new run; earlier runs are kept as history.
 *
 * @author Kwasi Adabo Boakye
 */

import { models, sequelize } from '../database/models/index.js';
import { notFound, badRequest } from '../utils/errors.js';
import { audit } from './audit.service.js';
import { getSetting } from './settings.service.js';
import { notifyPermissionHolders } from './notification.service.js';
import { ocrPageWorkflow, ocrPageFields } from '../workflows/ocrPage.workflow.js';

/**
 * Stores the result of an OCR run as a new set of pages for the scan, each with a first revision taken from the
 * engine. Pages below the low-confidence threshold, or without a confidence, are flagged for review. The scan's
 * searchable text is cleared until its new pages are approved. Reviewers are told in the application only.
 *
 * @param {object} file The ItemFile.
 * @param {{ pages: Array<{ text?: string, confidence?: number|null }> }} result The OCR result.
 * @returns {Promise<{ run: number, pages: number, needsReview: number }>}
 */
export async function storeOcrRun(file, result) {
  const threshold = Number(await getSetting('ocr.lowConfidenceThreshold')) || 0;
  const pages = result.pages?.length ? result.pages : [{ text: '', confidence: null }];
  const out = await sequelize.transaction(async (t) => {
    const run = (file.ocrRun || 0) + 1;
    let flagged = 0;
    for (const [i, p] of pages.entries()) {
      const confidence =
        p.confidence === null || p.confidence === undefined ? null : Number(Number(p.confidence).toFixed(2));
      const needsReview = confidence === null || confidence < threshold;
      if (needsReview) flagged += 1;
      const text = (p.text || '').trim() || null;
      const page = await models.OcrPage.create(
        { fileId: file.id, run, pageNumber: i + 1, text, confidence, needsReview, reviewStatus: 'pending' },
        { transaction: t },
      );
      await models.OcrRevision.create({ pageId: page.id, revision: 1, text, source: 'engine' }, { transaction: t });
    }
    await models.ItemFile.update(
      { ocrRun: run, ocrText: null, ocrCheckedById: null, ocrCheckedAt: null },
      { where: { id: file.id }, transaction: t },
    );
    return { run, pages: pages.length, needsReview: flagged };
  });
  const item = await models.Item.findByPk(file.itemId, { attributes: ['id', 'referenceCode'] });
  await notifyPermissionHolders(['ocr.review'], {
    eventType: 'ocr.completed',
    title: `OCR ready for review: ${item?.referenceCode ?? ''} ${file.label || file.originalFilename}`.trim(),
    body: `${out.pages} page${out.pages === 1 ? '' : 's'}, ${out.needsReview} flagged for review.`,
    link: `/staff/ocr/${file.id}`,
    entityType: 'ItemFile',
    entityId: file.id,
    email: false,
  });
  return out;
}

/**
 * Rebuilds a scan's searchable text from the approved pages of its latest run, and marks the scan's OCR as checked
 * when every one of those pages is approved.
 *
 * @param {string} fileId The scan.
 * @param {object} user Who made the change.
 * @param {import('sequelize').Transaction} t Current transaction.
 * @returns {Promise<void>}
 */
async function refreshSearchText(fileId, user, t) {
  const file = await models.ItemFile.findByPk(fileId, { transaction: t, lock: t.LOCK.UPDATE });
  const pages = await models.OcrPage.findAll({
    where: { fileId, run: file.ocrRun },
    order: [['pageNumber', 'ASC']],
    transaction: t,
  });
  const approved = pages.filter((p) => p.approvedForSearch);
  const allApproved = pages.length > 0 && approved.length === pages.length;
  await file.update(
    {
      ocrText:
        approved
          .map((p) => p.text || '')
          .join('\n\f\n')
          .trim() || null,
      ocrCheckedById: allApproved ? file.ocrCheckedById || user.id : null,
      ocrCheckedAt: allApproved ? file.ocrCheckedAt || new Date() : null,
    },
    { transaction: t },
  );
}

/**
 * Saves a corrected transcription of a page as a new revision; earlier revisions are kept. With `approve` the page
 * becomes searchable at once; otherwise it is marked as corrected and taken out of search until approved.
 *
 * @param {string} pageId Identifier of the page.
 * @param {{ text: string, note?: string, approve?: boolean }} input The corrected text, a note and whether to
 *   approve.
 * @param {object} user Reviewer.
 * @returns {Promise<object>} The updated page.
 * @throws {AppError} 404 when the page does not exist, 400 when it belongs to an earlier OCR run.
 */
export async function correctPage(pageId, { text, note, approve }, user) {
  return sequelize.transaction(async (t) => {
    const page = await models.OcrPage.findByPk(pageId, { transaction: t, lock: t.LOCK.UPDATE });
    if (!page) throw notFound('OCR page');
    await assertCurrent(page, t);
    const revision = page.currentRevision + 1;
    await models.OcrRevision.create(
      { pageId, revision, text, source: 'manual', editedById: user.id, note },
      { transaction: t },
    );
    const state = ocrPageWorkflow.next(page.reviewStatus, approve ? 'correct_and_approve' : 'correct');
    await page.update(
      {
        text,
        currentRevision: revision,
        ...ocrPageFields(state),
        reviewedById: user.id,
        reviewedAt: new Date(),
      },
      { transaction: t },
    );
    await refreshSearchText(page.fileId, user, t);
    await audit(
      {
        action: 'ocr.page_corrected',
        resourceType: 'OcrPage',
        resourceId: pageId,
        metadata: { fileId: page.fileId, pageNumber: page.pageNumber, revision, approved: Boolean(approve) },
        reason: note,
      },
      { transaction: t },
    );
    return page;
  });
}

/**
 * Approves pages of a scan's latest OCR run for search: all of them, or only those listed. Pages already approved
 * are left as they are.
 *
 * @param {string} fileId Identifier of the scan.
 * @param {string[]} [pageIds] Pages to approve; all pages when omitted.
 * @param {object} user Reviewer.
 * @returns {Promise<number>} Number of pages newly approved.
 */
export async function approvePages(fileId, pageIds, user) {
  return sequelize.transaction(async (t) => {
    const file = await models.ItemFile.findByPk(fileId, { transaction: t, attributes: ['id', 'ocrRun'] });
    if (!file) throw notFound('Scan');
    // Only pages the workflow lets be approved (not yet approved) are changed and counted.
    const approve = ocrPageWorkflow.transitions.approve;
    const where = {
      fileId,
      run: file.ocrRun,
      reviewStatus: approve.from,
      ...(pageIds?.length ? { id: pageIds } : {}),
    };
    const [count] = await models.OcrPage.update(
      {
        ...ocrPageFields(approve.to),
        reviewedById: user.id,
        reviewedAt: new Date(),
      },
      { where, transaction: t },
    );
    await refreshSearchText(fileId, user, t);
    await audit(
      { action: 'ocr.pages_approved', resourceType: 'ItemFile', resourceId: fileId, metadata: { count } },
      { transaction: t },
    );
    return count;
  });
}

/**
 * Returns the pages of a scan's latest OCR run, in page order.
 *
 * @param {{ id: string, ocrRun: number }} file The scan.
 * @returns {Promise<object[]>}
 */
export async function latestPages(file) {
  if (!file.ocrRun) return [];
  return models.OcrPage.findAll({
    where: { fileId: file.id, run: file.ocrRun },
    order: [['pageNumber', 'ASC']],
    include: [{ model: models.User, as: 'reviewedBy', attributes: ['id', 'fullName'] }],
  });
}

/**
 * Counts the review state of a scan's latest pages.
 *
 * @param {object[]} pages Pages of one run.
 * @returns {{ pages: number, approved: number, needsReview: number, meanConfidence: number|null }}
 */
export function summarise(pages) {
  const scored = pages.filter((p) => p.confidence !== null && p.confidence !== undefined);
  return {
    pages: pages.length,
    approved: pages.filter((p) => p.approvedForSearch).length,
    needsReview: pages.filter((p) => p.needsReview).length,
    meanConfidence: scored.length ? scored.reduce((n, p) => n + Number(p.confidence), 0) / scored.length : null,
  };
}

/**
 * Refuses changes to a page from an earlier OCR run, which is kept only as history.
 *
 * @param {object} page The page.
 * @param {import('sequelize').Transaction} t Current transaction.
 * @throws {AppError} 400 when the page is not from the latest run.
 */
async function assertCurrent(page, t) {
  const file = await models.ItemFile.findByPk(page.fileId, { transaction: t, attributes: ['ocrRun'] });
  if (!file || file.ocrRun !== page.run)
    throw badRequest('This page is from an earlier OCR run. Open the scan again to see its current text.');
}
