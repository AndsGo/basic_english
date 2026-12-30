import { expect, test } from '@playwright/test';

test.describe('Smooth desktop shortcuts and mobile interactions', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('basic-english-reading-enabled', 'false'));
    await page.goto('/basic_english/');
  });

  test('supports PC keyboard shortcuts across navigation, flashcards, and story reader, fitting flashcard controls on one screen', async ({ page }, testInfo) => {
    if (testInfo.project.name !== 'chromium') test.skip();
    await page.setViewportSize({ width: 1440, height: 900 });

    // ? opens shortcuts modal and Escape closes it
    await expect(page.getByRole('button', { name: 'Keyboard shortcuts' })).toBeVisible();
    await page.keyboard.press('?');
    await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeHidden();

    // Alt+4 jumps to Words (defaults to Practice training dashboard; List shows full word bank)
    await page.keyboard.press('Alt+4');
    await expect(page.getByRole('heading', { name: 'Course Words' })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByLabel('Word training dashboard')).toBeVisible();
    await page.getByRole('button', { name: 'List', exact: true }).click();
    await expect(page.getByText(/Showing 120 of \d+ words\./)).toBeVisible();

    // Switch to Flashcards: Previous / Flip / Next fits inside 900px viewport without scrolling
    await page.getByRole('button', { name: 'Flashcards' }).click();
    const flipButton = page.getByRole('button', { name: 'Flip' });
    const flipBox = await flipButton.boundingBox();
    expect(flipBox).not.toBeNull();
    expect(flipBox!.y + flipBox!.height).toBeLessThanOrEqual(900);

    // Tap card surface flips to back; Space flips back; ArrowRight advances
    const card = page.getByLabel('Word flashcards').getByRole('article');
    await card.click({ position: { x: 40, y: 40 } });
    await expect(page.getByRole('button', { name: 'Add to review' })).toBeVisible();
    await page.keyboard.press(' ');
    await expect(page.getByRole('button', { name: 'Add to review' })).toBeHidden();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByText(/^2 \/ \d+$/)).toBeVisible();

    // Stories: ArrowRight turns pages, Next story advances at end, Escape exits reader
    await page.getByRole('button', { name: 'Stories', exact: true }).click();
    await page.locator('.story-cover').first().click();
    await page.getByRole('button', { name: 'Read story', exact: true }).click();
    await expect(page.getByText('1 / 4')).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByText('2 / 4')).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('heading', { name: 'Your turn' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Next story' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.story-cover').first()).toBeVisible();
  });

  test('keeps mobile Continue bar aligned within viewport without horizontal overflow and compacts story reader toolbar', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });

    // Mobile Continue bar is genuinely fixed and centered symmetrically (left=16, right=374)
    const continueBtn = page.getByRole('button', { name: 'Continue' });
    await expect(continueBtn).toBeVisible();
    const box = await continueBtn.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeCloseTo(16, 0);
    expect(box!.x + box!.width).toBeCloseTo(374, 0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    // Mobile Story Reader toolbar stays compact on a single row (< 64px tall)
    await page.getByRole('button', { name: 'Words', exact: true }).click();
    // 4 primary Words tabs fit on a single row at 390px
    const modeButtons = page.locator('.words-view-modes button');
    await expect(modeButtons).toHaveCount(4);
    const firstTabBox = await modeButtons.first().boundingBox();
    const lastTabBox = await modeButtons.last().boundingBox();
    expect(firstTabBox).not.toBeNull();
    expect(lastTabBox).not.toBeNull();
    expect(Math.abs(firstTabBox!.y - lastTabBox!.y)).toBeLessThanOrEqual(2);
    await page.getByRole('button', { name: 'Flashcards', exact: true }).click();
    const mobileFlipBox = await page.getByRole('button', { name: 'Flip' }).boundingBox();
    const bottomNavBox = await page.getByRole('navigation', { name: 'Main navigation' }).boundingBox();
    expect(mobileFlipBox).not.toBeNull();
    expect(bottomNavBox).not.toBeNull();
    expect(mobileFlipBox!.y + mobileFlipBox!.height).toBeLessThanOrEqual(bottomNavBox!.y);

    await page.getByRole('button', { name: 'Stories', exact: true }).click();
    await page.locator('.story-cover').first().click();
    await page.getByRole('button', { name: 'Read story', exact: true }).click();
    const toolbarBox = await page.locator('.story-reader-toolbar').boundingBox();
    expect(toolbarBox).not.toBeNull();
    expect(toolbarBox!.height).toBeLessThanOrEqual(64);
  });
});
