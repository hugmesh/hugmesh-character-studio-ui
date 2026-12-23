import * as fs from 'node:fs';
import { expect, Page } from '@playwright/test';
import { Given, When, Then } from '../support/fixtures';
import { TESTIDS, gotoStudio, openTab } from '../../tests/helpers/studio';

/** Movement, props and the files that keep moving. */

const id = (testId: string): string => `[data-testid="${testId}"]`;

/** The SVG inside the preview picture. */
async function picture(page: Page): Promise<string> {
  const src = (await page.locator(TESTIDS.canvas).getAttribute('src')) ?? '';
  return decodeURIComponent(src.replace(/^[^,]*,/, ''));
}

/** Two looks at the preview, most of a second apart. */
async function changes(page: Page): Promise<boolean> {
  const first = await page.locator(TESTIDS.canvas).screenshot();
  await page.waitForTimeout(700);
  return !first.equals(await page.locator(TESTIDS.canvas).screenshot());
}

Given('the character studio is loaded on a device that allows motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await gotoStudio(page);
});

When('I switch to the art set {string}', async ({ page }, pack: string) => {
  await page.locator(TESTIDS.packSelect).selectOption(pack);
  await expect(page.locator(TESTIDS.packSelect)).toHaveValue(pack);
});

Then('the character is moving', async ({ page }) => {
  await expect.poll(() => picture(page)).toContain('@keyframes breathe');
  await expect.poll(() => changes(page)).toBe(true);
});

When('I give it {string} to hold and turn on {string}', async ({ page }, prop: string, extra: string) => {
  await openTab(page, 'moves');
  await page.locator(id(`cs-hold-${prop}`)).click();
  await page.locator(id(`cs-life-${extra}`)).check();
});

Then('the character holds something and has hearts', async ({ page }) => {
  await expect.poll(() => picture(page)).toContain('class="fx heart"');
  // The dark disc everything is held on.
  expect(await picture(page)).toContain('<circle r="86"');
});

When('I stop it moving', async ({ page }) => {
  await page.locator(id('cs-alive')).uncheck();
});

Then('the character is still', async ({ page }) => {
  await expect.poll(() => picture(page)).not.toContain('@keyframes');
  await expect.poll(() => changes(page)).toBe(false);
});

let file: string;
When('I download the moving {string}', async ({ page }, kind: string) => {
  const waiting = page.waitForEvent('download');
  await page.locator(id(`cs-export-moving-${kind}`)).click();
  const download = await waiting;
  expect(download.suggestedFilename()).toMatch(new RegExp(`-moving\\.${kind}$`));
  file = (await download.path())!;
});

Then('the file moves by itself as {string}', async ({ page }, kind: string) => {
  const type = kind === 'svg' ? 'svg+xml' : 'png';
  const url = `data:image/${type};base64,${fs.readFileSync(file).toString('base64')}`;
  await page.evaluate(src => {
    document.body.innerHTML = '<img data-testid="cs-canvas" width="384" height="384">';
    document.querySelector('img')!.src = src;
  }, url);
  await expect.poll(() => changes(page)).toBe(true);
});

When('I ask for moving stickers', async ({ page }) => {
  await openTab(page, 'stickers');
  await page.locator(id('cs-sticker-moving')).check();
});

Then('every sticker on the sheet moves and is under 1 MB', async ({ page }) => {
  const stickers = await page.locator(`${id('cs-sticker-sheet')} img`).evaluateAll(images =>
    Promise.all(images.map(async image => {
      const bytes = new Uint8Array(await (await fetch((image as HTMLImageElement).src)).arrayBuffer());
      const at = String.fromCharCode(...bytes.subarray(0, 200)).indexOf('acTL');
      return { frames: at < 0 ? 1 : new DataView(bytes.buffer).getUint32(at + 4), size: bytes.length };
    })));
  for (const { frames, size } of stickers) {
    expect(frames).toBe(32);
    expect(size).toBeLessThanOrEqual(1024 * 1024);
  }
});
