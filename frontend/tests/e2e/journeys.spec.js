/**
 * End-to-end journeys through the real application (API with demonstration data, and the web front end):
 *
 * - a visitor searches the catalogue and reads an open item's scans;
 * - an item goes all the way from registration to the portal: the Archivist registers, catalogues and uploads a
 *   scan, sends it for approval, and the Senior Archivist approves it;
 * - a member books a visit to see it, and the Archivist approves the visit, issues and takes back the item and
 *   completes the visit;
 * - each role sees only its own part of the staff menu.
 *
 * @author Kwasi Adabo Boakye
 */

import { test, expect } from '@playwright/test';
import { login, uniquePagePng } from './helpers.js';

/**
 * Signs the current user out by clearing the session cookies, so the next step can sign in as someone else.
 *
 * @param {import('@playwright/test').Page} page Browser page.
 * @returns {Promise<void>}
 */
const signOut = (page) => page.context().clearCookies();

test('a visitor searches and reads the scans of an open item', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Explore the/ })).toBeVisible();
  await page.locator('#hero-q').fill('trade unions');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page).toHaveURL(/\/search\?q=trade/);
  await page
    .getByRole('link', { name: /West African trade unions/ })
    .first()
    .click();
  await expect(page.getByRole('heading', { name: /West African trade unions/ })).toBeVisible();
  await expect(page.getByRole('img', { name: /Page 1|Scan 1/ })).toBeVisible();
  await page.getByRole('button', { name: 'Next scan' }).click();
  await expect(page.getByText('Cite this item')).toBeVisible();
});

test('an item goes from registration to the portal, and a member books a visit to see it', async ({ page }) => {
  const title = `E2E pamphlet ${Date.now().toString(36)}`;

  // The Archivist registers the item.
  await login(page, 'archivist@marms.local');
  await page.goto('/staff/items/new');
  await page.getByLabel('Type').selectOption('pamphlet');
  await page.getByLabel(/^Title/).fill(title);
  await page.getByRole('button', { name: 'Register item' }).click();
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  await expect(page.getByText(/Needed before approval/).first()).toBeVisible();

  // ...catalogues it...
  await page.getByLabel('Date as written').fill('1959');
  await page.getByLabel('From year').fill('1959');
  await page.getByLabel(/^Language/).fill('English');
  await page.getByLabel(/^Extent/).fill('1 pamphlet, 16 pages');
  await page.getByRole('textbox', { name: /^Description/ }).fill('A test pamphlet created by the end-to-end tests.');
  await page.getByLabel(/^Shelf location/).selectOption({ label: 'Stack B, shelf 4' });
  await page.getByText('Open', { exact: true }).click();
  await page.getByRole('button', { name: 'Save catalogue' }).click();
  await expect(page.getByText('Catalogue saved')).toBeVisible();

  // ...uploads a scan and waits for it to be processed...
  await page.getByRole('tab', { name: /Scans/ }).click();
  await page.locator('input[type=file]').setInputFiles({
    name: 'page-1.png',
    mimeType: 'image/png',
    buffer: uniquePagePng(title),
  });
  await expect(page.getByText(/uploaded; processing has started/)).toBeVisible();
  await expect(page.getByText('Ready', { exact: true })).toBeVisible({ timeout: 60_000 });

  // ...and sends it for approval.
  await page.getByRole('button', { name: 'Send for approval' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Send for approval' }).click();
  await expect(page.getByText('Now awaiting approval')).toBeVisible();
  const itemUrl = page.url();

  // The Senior Archivist approves it.
  await signOut(page);
  await login(page, 'senior.archivist@marms.local');
  await page.goto(itemUrl);
  await page.getByRole('button', { name: 'Approve and publish' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Approve and publish' }).click();
  await expect(page.getByText('Now published')).toBeVisible();

  // A member finds it and books a visit.
  await signOut(page);
  await login(page, 'member@marms.local');
  await page.goto(`/search?q=${encodeURIComponent(title)}`);
  await page.getByRole('link', { name: title }).click();
  await page.getByRole('link', { name: 'See it in the reading room' }).click();
  await expect(page.getByText(title)).toBeVisible();
  const day = new Date(Date.now() + 10 * 86400_000).toISOString().slice(0, 10);
  await page.getByLabel(/^Preferred day/).fill(day);
  await page.getByLabel(/What is it for/).fill('Research on labour history');
  await page.getByRole('button', { name: 'Send request' }).click();
  await expect(page.getByText(/Request REQ\/\d{4}\/\d{4} sent/)).toBeVisible();
  await page.waitForURL(/\/my\/requests\//);
  const heading = page.getByRole('heading', { level: 1 });
  await expect(heading).toContainText(/REQ\/\d{4}\/\d{4}/);
  const requestRef = (await heading.textContent()).match(/REQ\/\d{4}\/\d{4}/)[0];

  // The Archivist books the visit, issues the item, takes it back and completes the visit.
  await signOut(page);
  await login(page, 'archivist@marms.local');
  await page.goto(`/staff/requests?q=${encodeURIComponent(requestRef)}`);
  await page.getByText(requestRef).click();
  await page.getByRole('button', { name: 'Approve and book' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Book visit' }).click();
  await expect(page.getByText('Request updated')).toBeVisible();
  await page.getByRole('button', { name: 'Issue' }).click();
  await page.getByRole('button', { name: 'Record return' }).click();
  await expect(page.getByText(/returned/)).toBeVisible();
  await page.getByRole('button', { name: 'Visit completed' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Complete' }).click();
  await expect(page.getByText('Completed', { exact: true }).first()).toBeVisible();

  // The member sees the outcome.
  await signOut(page);
  await login(page, 'member@marms.local');
  await page.goto('/my');
  await expect(page.getByText(requestRef)).toBeVisible();
});

test('each role sees only its part of the staff menu', async ({ page }) => {
  await login(page, 'digitisation@marms.local');
  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(nav.getByRole('link', { name: 'Items' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Register an item' })).toHaveCount(0);
  await expect(nav.getByRole('link', { name: 'Requests' })).toHaveCount(0);
  await expect(nav.getByRole('link', { name: 'Users' })).toHaveCount(0);

  await signOut(page);
  await login(page, 'member@marms.local');
  await page.goto('/staff/items');
  await expect(page).toHaveURL(/\/my$/);
});

test('a member signs out from the account menu, on a wide screen and on a phone', async ({ page }) => {
  await login(page, 'member@marms.local');
  await page.getByRole('button', { name: 'Esi' }).click();
  await expect(page.getByText(/Signed in as/)).toBeVisible();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page.getByText('You have signed out')).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();
  // The session is really gone: the member area asks for a sign-in again.
  await page.goto('/my');
  await expect(page).toHaveURL(/\/login/);

  await page.setViewportSize({ width: 390, height: 800 });
  await login(page, 'member@marms.local');
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('navigation', { name: 'Mobile' }).getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByText('You have signed out')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();
});
