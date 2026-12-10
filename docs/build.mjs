/**
 * Prints the MARMS documents in docs/source to PDF.
 *
 *   cd frontend && npm install && cd .. && node docs/build.mjs
 *
 * Uses the Playwright already installed for the frontend's browser tests, with the installed Google Chrome (or
 * Playwright's own Chromium when PLAYWRIGHT_CHROMIUM=1). The user manual is also copied to frontend/public/docs, where
 * the portal's Help page links to it.
 *
 * @author Kwasi Adabo Boakye
 */

import { copyFile, mkdir } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const { chromium } = await import(
  pathToFileURL(path.join(here, '../frontend/node_modules/@playwright/test/index.mjs')).href
);

const DOCS = [
  { source: 'user-manual.html', pdf: 'MARMS-User-Manual.pdf', title: 'MARMS User Manual' },
  { source: 'quick-reference.html', pdf: 'MARMS-Quick-Reference.pdf', title: 'MARMS Quick Reference' },
  {
    source: 'infrastructure-estimate.html',
    pdf: 'MARMS-Infrastructure-and-Cost-Estimate.pdf',
    title: 'MARMS Infrastructure, Storage and Cost Estimate',
  },
  { source: 'demo-accounts.html', pdf: 'MARMS-Demo-Accounts-and-Roles.pdf', title: 'MARMS Demonstration Accounts and Roles' },
  { source: 'marms-explained.html', pdf: 'MARMS-Explained.pdf', title: 'MARMS Explained' },
  { source: 'security-assessment.html', pdf: 'MARMS-Security-Assessment.pdf', title: 'MARMS Security Assessment Report' },
];

const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM ? {} : { channel: 'chrome' });
try {
  const page = await browser.newPage();
  for (const doc of DOCS) {
    await page.goto(pathToFileURL(path.join(here, 'source', doc.source)).href, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    await page.pdf({
      path: path.join(here, doc.pdf),
      format: 'A4',
      printBackground: true,
      preferCSSPageSize: true,
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate: `<div style="width:100%;font:7.5pt Helvetica,Arial,sans-serif;color:#77705f;padding:0 15mm;display:flex;justify-content:space-between">
        <span>${doc.title} · Manhyia Archives</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>`,
    });
    console.log(`Wrote docs/${doc.pdf}`);
  }
} finally {
  await browser.close();
}

await mkdir(path.join(here, '../frontend/public/docs'), { recursive: true });
await copyFile(
  path.join(here, 'MARMS-User-Manual.pdf'),
  path.join(here, '../frontend/public/docs/marms-user-manual.pdf'),
);
console.log('Copied the manual to frontend/public/docs/marms-user-manual.pdf');
