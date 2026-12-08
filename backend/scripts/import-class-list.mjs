/**
 * Command-line script that imports a class list (a Word document) into MARMS
 * (`npm run classlist:import -- <list.docx> --as <email> [--create-classes] [--dry-run]`).
 *
 * - Each row's reference ("MAG 1/6/23") is matched to a record group by its code, and to a class within it.
 * - With --create-classes, a class that does not exist yet is created (titled "Class <code>", to be renamed);
 *   otherwise such rows are reported and skipped.
 * - Each row becomes a record registered by the given staff account, with its title, volumes, date and remarks.
 *   The thirty-year rule sets its access. Records are registered, not released: they go through description and
 *   review like any other before they appear in the public finding aids.
 * - A row whose reference is already used by a record is skipped, so running the script again (after an
 *   interruption, say) does not create duplicates.
 *
 * Options:
 *   --as <email>         Staff account that registers the records; it needs the "items.create" permission (required).
 *   --item-type <type>   Kind of record for every row (default: file).
 *   --create-classes     Create missing classes instead of skipping their rows.
 *   --dry-run            Read the list and report what would be imported, without changing anything.
 *
 * Every class and record created is recorded in the audit trail under the given account.
 *
 * @author Kwasi Adabo Boakye
 */

import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { models, sequelize } from '../src/database/models/index.js';
import { ITEM_TYPES } from '../src/database/models/library.js';
import { loadPrincipal } from '../src/middleware/auth.js';
import { requestContext } from '../src/utils/context.js';
import { audit } from '../src/services/audit.service.js';
import { registerItem } from '../src/modules/items/items.service.js';
import { registerSchema } from '../src/modules/items/items.validators.js';
import { readClassList, placeReference } from '../src/modules/units/classListImport.js';

const USAGE =
  'Usage: npm run classlist:import -- <list.docx> --as <email> [--item-type <type>] [--create-classes] [--dry-run]';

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

const valued = new Set(['--as', '--item-type']);
const file = process.argv.slice(2).find((a, i, all) => !a.startsWith('--') && !valued.has(all[i - 1]));
const email = option('--as')?.trim().toLowerCase();
const itemType = option('--item-type') || 'file';
const dryRun = process.argv.includes('--dry-run');
const createClasses = process.argv.includes('--create-classes');
if (!file || !email) fail(USAGE);
if (!ITEM_TYPES.includes(itemType)) fail(`--item-type must be one of: ${ITEM_TYPES.join(', ')}`);

const rows = readClassList(readFileSync(file));
if (!rows.length) fail('No class-list table (with Reference and Title columns) was found in the document.');

const user = await models.User.findOne({ where: { email } });
const principal = user && (await loadPrincipal(user.id));
if (!principal || principal.status !== 'active') fail(`No active account ${email}.`);
if (!principal.permissions.has('items.create')) fail(`${email} is not allowed to register records.`);

const units = await models.Unit.findAll();
const unitByCode = new Map(units.map((u) => [u.code, u]));
const classes = await models.RecordClass.findAll();
const classKey = (unitId, code) => `${unitId}|${code}`;
const classByKey = new Map(classes.map((c) => [classKey(c.unitId, c.code), c]));
const taken = new Set(
  (await models.Item.findAll({ attributes: ['archivalReference'], raw: true })).map((i) => i.archivalReference),
);

const plan = { register: [], noGroup: [], noClass: new Map(), duplicate: 0 };
for (const r of rows) {
  if (taken.has(r.reference)) {
    plan.duplicate += 1;
    continue;
  }
  const placed = placeReference(r.reference, [...unitByCode.keys()]);
  if (!placed) {
    plan.noGroup.push(r.reference);
    continue;
  }
  const unit = unitByCode.get(placed.groupCode);
  if (placed.classCode && !classByKey.has(classKey(unit.id, placed.classCode)) && !createClasses) {
    plan.noClass.set(
      `${unit.code}/${placed.classCode}`,
      (plan.noClass.get(`${unit.code}/${placed.classCode}`) || 0) + 1,
    );
    continue;
  }
  plan.register.push({ ...r, unit, classCode: placed.classCode });
}

console.log(
  `${basename(file)}: ${rows.length} rows. ${plan.register.length} to register, ${plan.duplicate} already registered, ` +
    `${plan.noGroup.length} with no matching record group, ` +
    `${[...plan.noClass.values()].reduce((a, b) => a + b, 0)} in classes that do not exist.`,
);
if (plan.noGroup.length) console.log('No record group for:', [...new Set(plan.noGroup)].slice(0, 20).join(', '));
if (plan.noClass.size)
  console.log(
    'Missing classes (use --create-classes to create them):',
    [...plan.noClass.entries()].map(([c, n]) => `${c} (${n})`).join(', '),
  );
if (dryRun) {
  console.log('Dry run: nothing changed. First rows:', plan.register.slice(0, 3));
  await sequelize.close();
  process.exit(0);
}

await requestContext.run({ user: principal }, async () => {
  let n = 0;
  for (const r of plan.register) {
    let classId = null;
    if (r.classCode) {
      let cls = classByKey.get(classKey(r.unit.id, r.classCode));
      if (!cls) {
        cls = await models.RecordClass.create({ unitId: r.unit.id, code: r.classCode, title: `Class ${r.classCode}` });
        await audit({
          action: 'record_class.create',
          resourceType: 'RecordClass',
          resourceId: cls.id,
          after: { reference: `${r.unit.code}/${r.classCode}` },
          metadata: { importedFrom: basename(file) },
        });
        classByKey.set(classKey(r.unit.id, r.classCode), cls);
      }
      classId = cls.id;
    }
    const base = {
      itemType,
      title: r.title.slice(0, 1000),
      archivalReference: r.reference,
      unitId: r.unit.id,
      classId,
      volumes: r.volumes,
      dateExpression: r.dateExpression?.slice(0, 255) || null,
      remarks: r.remarks?.slice(0, 2000) || null,
      internalNotes: `Imported from the class list ${basename(file)}, row ${r.row}.`,
    };
    // Years that do not pass the record checks are left out; the date as written is kept.
    const parsed = registerSchema.safeParse({ ...base, yearStart: r.yearStart, yearEnd: r.yearEnd });
    await registerItem(parsed.success ? parsed.data : registerSchema.parse(base), principal);
    n += 1;
    if (n % 100 === 0) console.log(`  ${n} of ${plan.register.length}`);
  }
  console.log(`Registered ${n} records.`);
});

await sequelize.close();
