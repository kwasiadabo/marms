/**
 * Safe handling of uploaded files.
 *
 * Every upload is treated as untrusted. Files are first written to a private temporary folder under random names.
 * Each file is then identified by its content signature rather than its name, checked against the formats accepted
 * for that purpose, given a SHA-256 checksum and moved to private storage. The temporary file is always deleted,
 * whatever the outcome. Uploaded files are never executed.
 *
 * @author Kwasi Adabo Boakye
 */

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import { fileTypeFromFile } from 'file-type';
import { env } from '../config/env.js';
import { badRequest } from '../utils/errors.js';
import { storage, buildKey } from './storage/index.js';

const TMP = path.resolve('uploads/tmp');
fs.mkdirSync(TMP, { recursive: true });

/**
 * Creates Multer middleware that saves uploaded files to the private temporary folder under random names.
 *
 * @param {number} [maxMb=env.MAX_UPLOAD_MB] Maximum size of each file in megabytes. At most 50 files are accepted
 *   per request.
 * @returns {import('multer').Multer}
 */
export const diskUpload = (maxMb = env.MAX_UPLOAD_MB) =>
  multer({
    storage: multer.diskStorage({
      destination: TMP,
      filename: (req, file, cb) => cb(null, `${crypto.randomUUID()}.upload`),
    }),
    limits: { fileSize: maxMb * 1024 * 1024, files: 50 },
  });

/**
 * Calculates the SHA-256 checksum of a file by streaming it.
 *
 * @param {string} file Path of the file.
 * @returns {Promise<string>} The checksum as lowercase hexadecimal.
 */
export async function sha256File(file) {
  const hash = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

// Formats accepted for scans of items: still images and PDF.
export const SCAN_TYPES = ['image/jpeg', 'image/png', 'image/tiff', 'image/webp', 'application/pdf'];

/**
 * Identifies a file's type from its content signature (its "magic bytes"), never from its name.
 *
 * @param {string} filePath Path of the uploaded file.
 * @returns {Promise<{ mediaType: string|null, ext: string|null }>} The detected media type, or null when the type is
 *   not recognised.
 */
export async function detectType(filePath) {
  const detected = await fileTypeFromFile(filePath);
  return detected ? { mediaType: detected.mime, ext: detected.ext } : { mediaType: null, ext: null };
}

/**
 * Checks, checksums and stores one uploaded file.
 *
 * The malware scan is not done here: it runs when the file is processed, before anything is made from it or shown.
 *
 * @param {{ path: string, originalname: string, size: number }} file The temporary file from Multer.
 * @param {{ area: string, allowed: string[] }} options Storage area for the key, and the media types allowed.
 * @returns {Promise<{ storageKey: string, sha256: string, mediaType: string, ext: string, size: number }>}
 * @throws {AppError} 400 when the file type is not accepted.
 */
export async function storeTempFile(file, { area, allowed }) {
  try {
    const { mediaType, ext } = await detectType(file.path);
    if (!mediaType || !allowed.includes(mediaType))
      throw badRequest(
        `"${file.originalname}" is not an accepted file type. Use ${allowed.map((t) => t.split('/')[1].toUpperCase()).join(', ')}.`,
      );
    const sha256 = await sha256File(file.path);
    const storageKey = buildKey(area, file.originalname);
    await storage.put(storageKey, fs.createReadStream(file.path), { contentType: mediaType });
    return { storageKey, sha256, mediaType, ext, size: file.size };
  } finally {
    await fsp.rm(file.path, { force: true });
  }
}

/**
 * Deletes temporary upload files, for example after a request fails validation before ingest.
 *
 * @param {Array<{ path: string }>} [files=[]] The temporary files.
 * @returns {Promise<void>}
 */
export async function cleanupFiles(files = []) {
  await Promise.all(files.map((f) => fsp.rm(f.path, { force: true })));
}
