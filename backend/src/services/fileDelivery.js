/**
 * Streams stored scans to the browser.
 *
 * Every route that calls this has already checked that the person may see the file. Responses never reveal storage
 * keys, carry a Content-Disposition with a safe file name, forbid content sniffing (so a file cannot be run as a
 * script) and support byte ranges, which lets the PDF viewer open large files page by page.
 *
 * @author Kwasi Adabo Boakye
 */

import { storage } from './storage/index.js';
import { notFound } from '../utils/errors.js';

// Image types every browser can show directly; others (TIFF) are shown through their viewing copy.
const BROWSER_IMAGES = ['image/jpeg', 'image/png', 'image/webp'];

/**
 * Chooses the stored object for a variant of a scan.
 *
 * - original: the file as uploaded.
 * - view: the JPEG viewing copy of an image, or the original for a PDF or a browser-friendly image without one.
 * - thumbnail: the small JPEG preview.
 *
 * @param {object} file The ItemFile.
 * @param {'original'|'view'|'thumbnail'} variant Which version to send.
 * @returns {{ key: string, mediaType: string, filename: string }|null} The object, or null when it does not exist.
 */
export function resolveVariant(file, variant) {
  const base = file.originalFilename.replace(/\.[^.]+$/, '');
  if (variant === 'original')
    return { key: file.storageKey, mediaType: file.mediaType, filename: file.originalFilename };
  if (variant === 'thumbnail')
    return file.thumbnailKey
      ? { key: file.thumbnailKey, mediaType: 'image/jpeg', filename: `${base}-thumbnail.jpg` }
      : null;
  if (file.accessKey) return { key: file.accessKey, mediaType: 'image/jpeg', filename: `${base}.jpg` };
  if (file.mediaType === 'application/pdf' || BROWSER_IMAGES.includes(file.mediaType))
    return { key: file.storageKey, mediaType: file.mediaType, filename: file.originalFilename };
  return null;
}

/**
 * Builds a Content-Disposition header value with a plain ASCII fallback name and the full UTF-8 name.
 *
 * @param {string} filename File name to suggest.
 * @param {boolean} download Whether the browser should save the file rather than show it.
 * @returns {string}
 */
export function contentDisposition(filename, download) {
  const ascii = filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `${download ? 'attachment' : 'inline'}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

/**
 * Sends a stored object, honouring a Range request.
 *
 * @param {import('express').Request} req The request (its Range header is used).
 * @param {import('express').Response} res The response.
 * @param {{ key: string, mediaType: string, filename: string }} object What to send.
 * @param {{ download?: boolean, cache?: string }} [options] Whether to offer it as a download, and Cache-Control.
 * @returns {Promise<void>}
 */
export async function sendObject(req, res, object, { download = false, cache = 'private, max-age=300' } = {}) {
  const head = await storage.head(object.key);
  if (!head.exists) throw notFound('File');
  const { body, contentLength, contentRange } = await storage.get(object.key, { range: req.get('range') });
  res.status(contentRange ? 206 : 200);
  res.set({
    'Content-Type': object.mediaType || 'application/octet-stream',
    'Content-Length': String(contentLength),
    'Content-Disposition': contentDisposition(object.filename, download),
    'Accept-Ranges': 'bytes',
    'Cache-Control': cache,
    'X-Content-Type-Options': 'nosniff',
  });
  if (contentRange) res.set('Content-Range', contentRange);
  body.on('error', () => res.destroy());
  body.pipe(res);
}

/**
 * Sends one variant of a scan.
 *
 * @param {import('express').Request} req The request.
 * @param {import('express').Response} res The response.
 * @param {object} file The ItemFile.
 * @param {'original'|'view'|'thumbnail'} variant Which version to send.
 * @param {{ download?: boolean, cache?: string }} [options]
 * @returns {Promise<void>}
 * @throws {AppError} 404 when that version does not exist (for example no thumbnail could be made).
 */
export async function sendStoredFile(req, res, file, variant, options) {
  const object = resolveVariant(file, variant);
  if (!object) throw notFound('File');
  await sendObject(req, res, object, options);
}
