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

const NOTE =
  'FICTIONAL DEMONSTRATION RECORD. This item does not describe a real holding of the Manhyia Archives.';

// Demonstration shelves, grouped by area. The items below are placed on some of them.
const SHELVES = [
  ['Stack A', 'Stack A, shelf 9'],
  ['Stack A', 'Stack A, shelf 10'],
  ['Stack B', 'Stack B, shelf 4'],
  ['Stack B', 'Stack B, shelf 5'],
  ['Manuscripts room', 'Manuscripts cabinet 2, drawer 1'],
  ['Manuscripts room', 'Manuscripts cabinet 2, drawer 2'],
  ['Photographs', 'Photograph box 1'],
  ['Serials room', 'Serials room, box 22'],
  ['Map room', 'Map chest, drawer 3'],
];

const ITEMS = [
  {
    status: 'published',
    accessLevel: 'open',
    pages: 3,
    itemType: 'pamphlet',
    title: 'Notes towards a history of West African trade unions',
    creator: 'A. K. Mensah (fictional)',
    publisher: 'Demonstration Press',
    placeOfPublication: 'Accra',
    dateExpression: '1958',
    yearStart: 1958,
    language: 'English',
    subjects: ['Trade unions', 'West Africa', 'Labour history'],
    extent: '1 pamphlet, 24 pages',
    callNumber: 'DEMO 331.88 MEN',
    shelfLocation: 'Stack B, shelf 4',
  },
  {
    status: 'published',
    accessLevel: 'open',
    pages: 2,
    itemType: 'letter',
    title: 'Letter on the planning of a regional library conference',
    creator: 'E. Owusu (fictional)',
    dateExpression: '12 March 1961',
    yearStart: 1961,
    language: 'English',
    subjects: ['Libraries', 'Conferences'],
    extent: '1 letter, 2 leaves',
    callNumber: 'DEMO MS 12/3',
    shelfLocation: 'Manuscripts cabinet 2, drawer 1',
  },
  {
    status: 'published',
    accessLevel: 'description_only',
    pages: 0,
    itemType: 'book',
    title: 'Independence and after: essays on African affairs',
    creator: 'Various authors (fictional)',
    publisher: 'Demonstration Books',
    placeOfPublication: 'London',
    dateExpression: '1966',
    yearStart: 1966,
    language: 'English',
    subjects: ['Decolonisation', 'Africa', 'Politics'],
    extent: '1 volume, 312 pages',
    callNumber: 'DEMO 960.32 IND',
    shelfLocation: 'Stack A, shelf 9',
  },
  {
    status: 'published',
    accessLevel: 'description_only',
    pages: 0,
    itemType: 'photograph',
    title: 'Photograph of a reading room, black and white',
    dateExpression: 'c. 1970s',
    yearStart: 1970,
    yearEnd: 1979,
    language: 'No linguistic content',
    subjects: ['Libraries', 'Photographs'],
    extent: '1 photograph, 20 × 25 cm',
    callNumber: 'DEMO PH 4',
    shelfLocation: 'Photograph box 1',
  },
  {
    status: 'awaiting_approval',
    accessLevel: 'open',
    pages: 0,
    itemType: 'newspaper',
    title: 'Weekly newsletter of a students’ union, issue 7',
    dateExpression: '1972',
    yearStart: 1972,
    language: 'English',
    subjects: ['Students', 'Newsletters'],
    extent: '1 issue, 8 pages',
    callNumber: 'DEMO SER 22/7',
    shelfLocation: 'Serials room, box 22',
  },
  {
    status: 'digitisation',
    accessLevel: 'open',
    pages: 0,
    itemType: 'map',
    title: 'Hand-drawn map of a district, with annotations',
    dateExpression: '1955',
    yearStart: 1955,
    language: 'English',
    extent: '1 map, 60 × 45 cm',
    callNumber: 'DEMO MAP 3',
    shelfLocation: 'Map chest, drawer 3',
  },
  {
    status: 'cataloguing',
    accessLevel: 'description_only',
    pages: 0,
    itemType: 'manuscript',
    title: 'Notebook of meeting minutes',
    dateExpression: '1963–1964',
    yearStart: 1963,
    yearEnd: 1964,
    extent: '1 notebook',
  },
  {
    status: 'registered',
    accessLevel: 'description_only',
    pages: 0,
    itemType: 'periodical',
    title: 'Bound volume of a cultural review, volume 3',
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
        where: { email: ['head.librarian@marms.local', 'archivist@marms.local', 'digitisation@marms.local'] },
      })
    ).map((u) => [u.email.split('@')[0], u.id]),
  );
  const shelves = {};
  for (const [area, name] of SHELVES) {
    const [shelf] = await models.Shelf.findOrCreate({ where: { name }, defaults: { name, area } });
    shelves[name] = shelf.id;
  }
  const archivist = users.archivist;
  const head = users['head.librarian'];
  for (const [index, def] of ITEMS.entries()) {
    const { pages, status, shelfLocation, ...fields } = def;
    const published = status === 'published';
    const item = await models.Item.create({
      ...fields,
      status,
      shelfId: shelves[shelfLocation] ?? null,
      referenceCode: await nextReference('MA'),
      description: status === 'registered' ? null : `${NOTE} Generated so the system can be tried out.`,
      acquisitionMethod: index % 2 ? 'donation' : 'purchase',
      acquiredFrom: index % 2 ? 'Private donor (fictional)' : 'Demonstration bookseller',
      rightsStatement: published ? 'For private study and research. Ask the library before reproducing.' : null,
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
        note: 'Demonstration item placed directly at this stage.',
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
