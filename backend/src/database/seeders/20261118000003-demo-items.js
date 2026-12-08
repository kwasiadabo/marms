/**
 * Seeder: demonstration items, only in development (never in production or the automated tests, and only when
 * SEED_DEMO_DATA is enabled).
 *
 * The items are fictional and say so in their descriptions. They cover every stage of the workflow so each role has
 * something to work on, and the published open items get generated page images (plain shapes, no real content) that
 * the API processes into viewing copies and thumbnails when it starts.
 *
 * @author Kwasi Adabo Boakye
 */

import sharp from 'sharp';
import { models } from '../models/index.js';
import { env } from '../../config/env.js';
import { nextReference } from '../../services/referenceCode.service.js';
import { storage, buildKey } from '../../services/storage/index.js';
import { sha256 } from '../../utils/crypto.js';

const NOTE = 'FICTIONAL DEMONSTRATION RECORD. It does not describe a real holding of the Manhyia Archives.';

// Demonstration storage locations, grouped by repository. The records below are placed on some of them.
const SHELVES = [
  ['Repository 1', 'Repository 1, bay A, shelf 1'],
  ['Repository 1', 'Repository 1, bay A, shelf 2'],
  ['Repository 2', 'Repository 2, bay C, shelf 4'],
  ['Repository 3', 'Repository 3, court dockets, shelf 2'],
];

// Fictional records, placed in the real record groups and classes with reference numbers from 9001, so they can
// never be mistaken for, or collide with, real holdings.
const ITEMS = [
  {
    status: 'published',
    accessLevel: 'open',
    pages: 2,
    group: 'MAG 2',
    cls: '1',
    archivalReference: 'MAG 2/1/9001',
    itemType: 'file',
    title: 'Arrangements for a durbar of chiefs (fictional)',
    dateExpression: '1950-52',
    yearStart: 1950,
    yearEnd: 1952,
    volumes: 1,
    subjects: ['Durbars', 'Chiefs'],
    shelfLocation: 'Repository 1, bay A, shelf 1',
  },
  {
    status: 'published',
    accessLevel: 'open',
    pages: 2,
    group: 'MAG 9/A2',
    cls: '2',
    archivalReference: 'MAG 9/A2/2/9001',
    itemType: 'court_docket',
    title: 'Kwame Asante vrs. Yaw Boadu (fictional)',
    plaintiff: 'Kwame Asante (fictional)',
    defendant: 'Yaw Boadu (fictional)',
    court: 'A2',
    caseNumber: '12/48',
    caseNature: 'land',
    dateExpression: '1948',
    yearStart: 1948,
    volumes: 1,
    shelfLocation: 'Repository 3, court dockets, shelf 2',
  },
  {
    status: 'published',
    accessLevel: 'restricted',
    pages: 1,
    group: 'MAG 1',
    cls: '1',
    archivalReference: 'MAG 1/1/9001',
    itemType: 'file',
    title: 'Papers on a stool succession dispute (fictional)',
    dateExpression: '1955-57',
    yearStart: 1955,
    yearEnd: 1957,
    volumes: 2,
    remarks: "Restricted: production needs the Archivist's approval.",
    shelfLocation: 'Repository 1, bay A, shelf 2',
  },
  {
    status: 'published',
    accessLevel: 'closed',
    pages: 0,
    group: 'MAG 21',
    cls: '1',
    archivalReference: 'MAG 21/1/9001',
    itemType: 'minute_book',
    title: 'Minutes of a council committee (fictional)',
    dateExpression: '2001-03',
    yearStart: 2001,
    yearEnd: 2003,
    volumes: 1,
    shelfLocation: 'Repository 2, bay C, shelf 4',
  },
  {
    status: 'awaiting_approval',
    accessLevel: 'open',
    pages: 0,
    group: 'MAG 4',
    cls: '2',
    archivalReference: 'MAG 4/2/9001',
    itemType: 'account_book',
    title: 'Cocoa tribute pay sheets (fictional)',
    dateExpression: '1943',
    yearStart: 1943,
    volumes: 2,
    shelfLocation: 'Repository 2, bay C, shelf 4',
  },
  {
    status: 'digitisation',
    accessLevel: 'open',
    pages: 0,
    group: 'MAG 10',
    cls: '2',
    archivalReference: 'MAG 10/2/9001',
    itemType: 'court_docket',
    title: 'Akua Mensah vrs. Kofi Badu (fictional)',
    plaintiff: 'Akua Mensah (fictional)',
    defendant: 'Kofi Badu (fictional)',
    court: 'B',
    caseNumber: '7/36',
    caseNature: 'debt',
    dateExpression: '1936',
    yearStart: 1936,
    volumes: 1,
    shelfLocation: 'Repository 3, court dockets, shelf 2',
  },
  {
    status: 'cataloguing',
    accessLevel: 'open',
    pages: 0,
    group: 'MAG 7',
    cls: '4',
    itemType: 'report',
    title: 'Native court returns (fictional)',
    dateExpression: '1950',
    yearStart: 1950,
  },
  {
    status: 'registered',
    accessLevel: 'open',
    pages: 0,
    group: 'MAG 1',
    itemType: 'file',
    title: 'Box of papers received from a council office (fictional)',
  },
];

/**
 * Draws a plain page image: a cream sheet with grey bars standing for lines of text.
 *
 * @param {number} n Page number, which varies the layout.
 * @returns {Promise<Buffer>} A PNG image.
 */
async function pageImage(n) {
  const bars = Array.from({ length: 18 }, (_, i) => {
    const width = 900 - ((i * 37 + n * 53) % 260);
    return `<rect x="150" y="${220 + i * 62}" width="${width}" height="22" rx="4" fill="#8d8a80"/>`;
  }).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1600"><rect width="1200" height="1600" fill="#f4efe1"/><rect x="150" y="120" width="560" height="44" rx="6" fill="#5f5b50"/>${bars}<rect x="560" y="1460" width="80" height="22" rx="4" fill="#8d8a80"/></svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

/**
 * Creates the demonstration items, if no items exist yet.
 *
 * @returns {Promise<void>}
 */
export async function up() {
  if (!env.SEED_DEMO_DATA || ['production', 'test'].includes(env.NODE_ENV)) return;
  if (await models.Item.count()) return;
  const users = Object.fromEntries(
    (
      await models.User.findAll({
        where: { email: ['senior.archivist@marms.local', 'archivist@marms.local', 'digitisation@marms.local'] },
      })
    ).map((u) => [u.email.split('@')[0], u.id]),
  );
  const shelves = {};
  for (const [area, name] of SHELVES) {
    const [shelf] = await models.Shelf.findOrCreate({ where: { name }, defaults: { name, area } });
    shelves[name] = shelf.id;
  }
  const archivist = users.archivist;
  const head = users['senior.archivist'];
  const units = Object.fromEntries((await models.Unit.findAll()).map((u) => [u.code, u.id]));
  const classes = await models.RecordClass.findAll();
  const classId = (group, code) => classes.find((c) => c.unitId === units[group] && c.code === code)?.id ?? null;
  for (const [index, def] of ITEMS.entries()) {
    const { pages, status, shelfLocation, group, cls, ...fields } = def;
    const published = status === 'published';
    const item = await models.Item.create({
      ...fields,
      status,
      shelfId: shelves[shelfLocation] ?? null,
      unitId: units[group] ?? null,
      classId: cls ? classId(group, cls) : null,
      closedUntil: fields.accessLevel === 'closed' ? `${(fields.yearEnd || fields.yearStart) + 31}-01-01` : null,
      language: 'English',
      referenceCode: await nextReference('MA'),
      description: status === 'registered' ? null : `${NOTE} Generated so the system can be tried out.`,
      acquisitionMethod: 'transfer',
      acquiredFrom: 'Demonstration transfer (fictional)',
      rightsStatement: published ? 'For private study and research. Ask the Archivist before reproducing.' : null,
      copiesAllowed: true,
      needsDigitisation: pages > 0 || status === 'digitisation',
      registeredById: archivist,
      cataloguedById: status === 'registered' ? null : archivist,
      submittedById: ['published', 'awaiting_approval'].includes(status) ? archivist : null,
      submittedAt: ['published', 'awaiting_approval'].includes(status) ? new Date() : null,
      approvedById: published ? head : null,
      publishedAt: published ? new Date(Date.now() - index * 86400_000) : null,
    });
    await models.ItemEvent.create({ itemId: item.id, action: 'registered', toStatus: 'registered', userId: archivist });
    if (status !== 'registered')
      await models.ItemEvent.create({
        itemId: item.id,
        action: 'demo_seeded',
        toStatus: status,
        note: 'Demonstration record placed directly at this stage.',
        userId: archivist,
      });
    for (let p = 1; p <= pages; p += 1) {
      const buffer = await pageImage(p + index);
      const storageKey = buildKey('scans', `demo-page-${p}.png`);
      await storage.put(storageKey, buffer);
      await models.ItemFile.create({
        itemId: item.id,
        sequence: p,
        label: `Page ${p}`,
        originalFilename: `demo-page-${p}.png`,
        mediaType: 'image/png',
        sizeBytes: buffer.length,
        sha256: sha256(buffer),
        storageKey,
        // Processed (malware scan, viewing copy, thumbnail) when the API starts.
        status: 'processing',
        ocrStatus: 'pending',
        uploadedById: users.digitisation,
      });
    }
  }
}

/**
 * Intentionally does nothing. Use `npm run db:reset` to rebuild a development database from scratch.
 *
 * @returns {Promise<void>}
 */
export async function down() {}
