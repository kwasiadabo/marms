/**
 * Command-line script that imports a handwritten Archives Index (a Word document) into a library unit
 * (`npm run index:import -- <file.docx> --unit-code BAA --unit-name "Bureau of African Affairs" --as <email>`).
 *
 * - The unit is found by its code, or created with the given name.
 * - Each box in the Ref. No column becomes a shelf (named as written, such as GPL/A/1/1, in an area named after the
 *   unit), unless a shelf with that name already exists.
 * - Each row becomes an item registered by the given staff account, in the order of the index, so the items keep
 *   that order in the Archives Index download. The former reference becomes the item's identifier and the year its
 *   date; files marked "Closed" are for staff only and cannot be copied. Items are registered, not catalogued: they
 *   go through cataloguing and approval like any other before anything reaches the public portal.
 * - Every item notes the row it came from, so running the script again (after an interruption, say) skips the rows
 *   already imported.
 *
 * Options:
 *   --unit-code <code>   Code of the unit (required).
 *   --unit-name <name>   Name for the unit if it has to be created (defaults to the heading above the table).
 *   --as <email>         Staff account that registers the items; it needs the "items.create" permission (required).
 *   --item-type <type>   Item type for every row (default: manuscript).
 *   --table <n>          Which table of the document to import, counting from 1 (needed when there are several).
 *   --dry-run            Read the index and report what would be imported, without changing anything.
 *
 * Every unit, shelf and item created is recorded in the audit trail under the given account.
 *
 * @author Kwasi Adabo Boakye
 */

import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { Op } from 'sequelize';
import { models, sequelize } from '../src/database/models/index.js';
import { ITEM_TYPES } from '../src/database/models/library.js';
import { loadPrincipal } from '../src/middleware/auth.js';
import { requestContext } from '../src/utils/context.js';
import { audit } from '../src/services/audit.service.js';
import { registerItem } from '../src/modules/items/items.service.js';
import { registerSchema } from '../src/modules/items/items.validators.js';
import { readArchivesIndex } from '../src/modules/units/archivesIndexImport.js';

const USAGE =
  'Usage: npm run index:import -- <index.docx> --unit-code <code> --as <email> ' +
  '[--unit-name <name>] [--item-type <type>] [--table <n>] [--dry-run]';

/**
 * Reads the value following an option.
 *
 * @param {string} name Option name, such as "--as".
 * @returns {string|undefined}
 */
const option = (name) => {
  const i = process.argv.indexOf(name);
  return i > -1 ? process.argv[i + 1] : undefined;
};

/**
 * Stops with a message.
 *
 * @param {string} message What went wrong.
 * @returns {never}
 */
function fail(message) {
  console.error(message);
  process.exit(1);
}

const valued = new Set(['--unit-code', '--unit-name', '--as', '--item-type', '--table']);
const file = process.argv.slice(2).find((a, i, all) => !a.startsWith('--') && !valued.has(all[i - 1]));
const unitCode = option('--unit-code')?.trim().toUpperCase();
const email = option('--as')?.trim().toLowerCase();
const itemType = option('--item-type') || 'manuscript';
const dryRun = process.argv.includes('--dry-run');
if (!file || !unitCode || !email) fail(USAGE);
if (!ITEM_TYPES.includes(itemType)) fail(`--item-type must be one of: ${ITEM_TYPES.join(', ')}`);

const sections = readArchivesIndex(readFileSync(file));
if (!sections.length) fail('The document has no table.');
const tableNo = Number(option('--table') || (sections.length === 1 ? 1 : 0));
if (!tableNo || !sections[tableNo - 1])
  fail(`The document has ${sections.length} tables; choose one with --table 1 to --table ${sections.length}.`);
const section = sections[tableNo - 1];
const unitName = option('--unit-name')?.trim() || section.heading;
const source = basename(file);
const marker = (row) => `Imported from the Archives Index (${source}), table ${tableNo}, row ${row}.`;

const user = await models.User.findOne({ where: { email } });
const principal = user && (await loadPrincipal(user.id));
if (!principal || principal.status !== 'active') fail(`No active account ${email}.`);
if (!principal.permissions.has('items.create')) fail(`${email} is not allowed to register items.`);

const boxes = [...new Set(section.entries.map((e) => e.shelf).filter(Boolean))];
console.log(
  `${source}, table ${tableNo} ("${section.heading}"): ${section.entries.length} entries in ${boxes.length} boxes` +
    (section.skipped ? `, ${section.skipped} empty row(s) skipped` : ''),
);

await requestContext.run({ user: principal }, async () => {
  let unit = await models.Unit.findOne({ where: { code: unitCode } });
  const done = new Set(
    unit
      ? (
          await models.Item.findAll({
            where: { unitId: unit.id, internalNotes: { [Op.like]: `Imported from the Archives Index (%` } },
            attributes: ['internalNotes'],
            raw: true,
          })
        ).map((i) => i.internalNotes.split('\n')[0])
      : [],
  );
  const todo = section.entries.filter((e) => !done.has(marker(e.row)));
  const existingShelves = new Map(
    (await models.Shelf.findAll({ where: { name: boxes }, raw: true })).map((s) => [s.name, s]),
  );
  console.log(
    `Unit ${unitCode}: ${unit ? `"${unit.name}" exists` : `"${unitName}" will be created`}. ` +
      `${boxes.length - existingShelves.size} new shelves. ` +
      `${todo.length} items to register${done.size ? ` (${done.size} already imported)` : ''}.`,
  );
  if (dryRun) {
    console.log('Dry run: nothing changed. First entries:', todo.slice(0, 3));
    return;
  }

  if (!unit) {
    unit = await models.Unit.create({ code: unitCode, name: unitName });
    await audit({
      action: 'unit.create',
      resourceType: 'Unit',
      resourceId: unit.id,
      after: { code: unitCode, name: unitName },
      metadata: { importedFrom: source },
    });
  } else if (!unit.active) fail(`Unit ${unitCode} has been retired. Bring it back into use first.`);

  const shelfIds = new Map([...existingShelves].map(([name, s]) => [name, s.id]));
  for (const name of boxes) {
    if (shelfIds.has(name)) continue;
    const shelf = await models.Shelf.create({ name, area: unit.name });
    await audit({
      action: 'shelf.create',
      resourceType: 'Shelf',
      resourceId: shelf.id,
      after: { name, area: unit.name },
      metadata: { importedFrom: source },
    });
    shelfIds.set(name, shelf.id);
  }

  let n = 0;
  for (const e of todo) {
    const closed = /\bclosed\b/i.test(e.remarks || '');
    const notes = [marker(e.row), e.remarks && `Remarks in the index: ${e.remarks}`].filter(Boolean).join('\n');
    const base = {
      itemType,
      title: e.title.slice(0, 1000),
      identifier: e.identifier?.slice(0, 120) || null,
      dateExpression: e.dateExpression?.slice(0, 255) || null,
      shelfId: e.shelf ? shelfIds.get(e.shelf) : null,
      unitId: unit.id,
      internalNotes: notes,
      ...(closed ? { accessLevel: 'staff_only', copiesAllowed: false } : {}),
    };
    // Years that do not pass the item checks are left out; the date as written is kept.
    const parsed = registerSchema.safeParse({ ...base, yearStart: e.yearStart, yearEnd: e.yearEnd });
    await registerItem(parsed.success ? parsed.data : registerSchema.parse(base), principal);
    n += 1;
    if (n % 100 === 0) console.log(`  ${n} of ${todo.length}`);
  }
  console.log(`Registered ${n} items in ${unit.name} (${unitCode}).`);
});

await sequelize.close();
