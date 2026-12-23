import * as fs from 'node:fs';
import { expect } from '@playwright/test';
import { When, Then } from '../support/fixtures';
import { TESTIDS, gotoStudio, openSlot, openTab } from '../../tests/helpers/studio';

/** Face sliders, the user's own expressions, stickers and the copy in this browser. */

const id = (testId: string): string => `[data-testid="${testId}"]`;

// ─── face sliders ───────────────────────────────────────────────────

When('I set the {string} {string} slider to its highest', async ({ page }, slot: string, key: string) => {
  await openSlot(page, slot);
  await page.locator(id(`cs-face-${slot}-${key}`)).press('End');
});

When('I reset the {string} sliders', async ({ page }, slot: string) => {
  await page.locator(id(`cs-face-${slot}-reset`)).click();
});

// ─── expressions of the user's own ──────────────────────────────────

const own = '[data-testid^="cs-expr-custom-"]';

When(
  'I make an expression called {string} from {string} with {string} for {string}',
  async ({ page }, name: string, base: string, partId: string, slot: string) => {
    await openTab(page, 'expressions');
    await page.locator(id('cs-expr-new')).click();
    await page.locator(id('cs-expr-base')).selectOption(base);
    await page.locator(id(`cs-expr-pick-${slot}-${partId}`)).click();
    await page.locator(id('cs-expr-name')).fill(name);
    await page.locator(id('cs-expr-save')).click();
    await expect(page.locator(id('cs-expr-status'))).toContainText(name);
  },
);

Then('my expression {string} is on show', async ({ page }, name: string) => {
  await expect(page.locator(own, { hasText: name })).toHaveAttribute('aria-pressed', 'true');
});

Then('my expression {string} is listed', async ({ page }, name: string) => {
  await openTab(page, 'expressions');
  await expect(page.locator(own, { hasText: name })).toHaveCount(1);
});

When('I delete my expression {string}', async ({ page }, name: string) => {
  await page.getByRole('button', { name: `Delete ${name}` }).click();
});

Then('I have no expressions of my own', async ({ page }) => {
  await expect(page.locator(own)).toHaveCount(0);
});

// ─── stickers ───────────────────────────────────────────────────────

When('I make {string} stickers', async ({ page }, framing: string) => {
  await openTab(page, 'stickers');
  await page.locator(id(`cs-sticker-framing-${framing}`)).click();
  await page.locator(id('cs-sticker-make')).click();
  await expect(page.locator(id('cs-sticker-status'))).toContainText('Made', { timeout: 60_000 });
});

Then('the sheet has {int} stickers', async ({ page }, count: number) => {
  await expect(page.locator(`${id('cs-sticker-sheet')} > li img`)).toHaveCount(count);
});

Then(
  'I can download the sheet as a zip of {int} pictures that know where the mouth is',
  async ({ page }, count: number) => {
    const waiting = page.waitForEvent('download');
    await page.locator(id('cs-sticker-zip')).click();
    const file = await waiting;
    expect(file.suggestedFilename()).toMatch(/\.zip$/);
    // The zip stores its files as they are, so the PNGs can be counted in place.
    const bytes = fs.readFileSync((await file.path())!).toString('latin1');
    expect(bytes.split('\x89PNG\r\n').length - 1).toBe(count);
    expect(bytes.split('hug-face\0{"v":1,"mouth":').length - 1).toBe(count);
  },
);

Then('the sticker sheet is marked out of date', async ({ page }) => {
  await openTab(page, 'stickers');
  await expect(page.locator(id('cs-sticker-stale'))).toBeVisible();
});

// ─── the copy in this browser ───────────────────────────────────────

Then('the studio says my character is saved in this browser only', async ({ page }) => {
  await expect(page.locator(id('cs-autosave'))).toContainText('Saved in this browser only.');
});

When('I reload the studio', async ({ page }) => {
  await gotoStudio(page);
  await expect(page.locator(TESTIDS.validity)).toBeVisible();
});
