import { expect, test } from '@playwright/test';
import fs from 'node:fs/promises';

test.describe('Batch 1: Beginner story warm-up, shareable study card, and backup smart merge', () => {
  test('diverts Day 1 beginners into a 1-minute starter story, generates a 1080x1350 PNG study card, and passes responsive/theme/Chinese checks', async ({
    page,
  }, testInfo) => {
    if (testInfo.project.name !== 'chromium') test.skip();

    await page.addInitScript(() => {
      localStorage.setItem('basic-english-reading-enabled', 'false');
    });
    await page.goto('/basic_english/');

    // Verify empty mastery review is hidden on Day 1 + beginner story warm-up visible across 1440px, 390px, and 320px
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await expect(page.getByText('No mastery review due today.')).toHaveCount(0);
      await expect(page.getByRole('heading', { name: 'Introduce yourself' })).toBeVisible();
      await expect(page.getByLabel('Beginner story warm-up')).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
    }

    // Toggle Chinese help and Dark theme in Me -> Settings, verify responsive rendering on 320px
    await page.getByRole('button', { name: 'Me' }).click();
    await page.getByLabel('Show Chinese help').click();
    await page.getByRole('radio', { name: 'Dark' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    await page.setViewportSize({ width: 320, height: 740 });
    const meOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(meOverflow).toBeLessThanOrEqual(0);

    await page.getByRole('button', { name: 'Today' }).click();
    await expect(page.getByText(/可以先听读一本 1 分钟有声小绘本/)).toBeVisible();
    const todayDarkOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(todayDarkOverflow).toBeLessThanOrEqual(0);

    // Click "Read a 1-minute story first" -> jumps straight into Page 1 of starter story
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.getByRole('button', { name: 'Read a 1-minute story first' }).click();
    await expect(page.getByText('1 / 4')).toBeVisible({ timeout: 15_000 });

    // Advance through 4 pages to Your turn
    for (let i = 0; i < 3; i += 1) {
      await page.getByRole('button', { name: 'Next page' }).click();
    }
    await page.getByRole('button', { name: 'Finish story' }).click();
    await expect(page.getByRole('heading', { name: 'Your turn' })).toBeVisible();

    // Pick the correct comprehension answer
    const answerButtons = page.getByRole('group', { name: 'Story question answers' }).locator('button');
    const answerCount = await answerButtons.count();
    for (let idx = 0; idx < answerCount; idx += 1) {
      await answerButtons.nth(idx).click();
      if (await page.getByLabel('Your sentence').isVisible()) break;
    }

    await page.getByLabel('Your sentence').fill('This is my good friend Lin.');
    await page.getByRole('button', { name: 'Save my sentence' }).click();
    await expect(page.getByText('Saved on this device.')).toBeVisible();

    // Open Paper-Style Shareable Study Card modal and verify real 1080x1350 PNG output
    await page.getByRole('button', { name: 'Create study card' }).click();
    const dialog = page.getByRole('dialog', { name: 'Your study card' });
    await expect(dialog).toBeVisible();

    const previewImg = dialog.getByRole('img', { name: /Study card preview:/ });
    await expect(previewImg).toBeVisible();
    const dimensions = await previewImg.evaluate((img: HTMLImageElement) => ({
      srcPrefix: img.src.slice(0, 22),
      naturalWidth: img.naturalWidth,
      naturalHeight: img.naturalHeight,
    }));
    expect(dimensions.srcPrefix).toBe('data:image/png;base64,');
    expect(dimensions.naturalWidth).toBe(1080);
    expect(dimensions.naturalHeight).toBe(1350);

    // Download PNG card
    const downloadPromise = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Download card' }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^basic-english-story-.*\.png$/);

    // Escape closes the modal WITHOUT exiting the story reader
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('heading', { name: 'Your turn' })).toBeVisible();
  });

  test('exports local backup JSON and smart-merges an imported backup from another device in Me -> Settings', async ({
    page,
  }, testInfo) => {
    if (testInfo.project.name !== 'chromium') test.skip();

    await page.addInitScript(() => {
      localStorage.setItem('basic-english-reading-enabled', 'false');
      localStorage.setItem(
        'basic-english-story-under-the-chair-progress',
        JSON.stringify({
          read: true,
          sentence: 'My bag is under the desk.',
          pageIndex: 4,
          lastOpenedAt: '2026-12-22T08:00:00.000Z',
        }),
      );
    });

    await page.goto('/basic_english/');
    await page.getByRole('button', { name: 'Me' }).click();

    // Export current device backup
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export backup' }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^basic-english-backup-\d{4}-\d{2}-\d{2}\.json$/);
    const exportedPath = await download.path();
    expect(exportedPath).toBeTruthy();
    const exportedJson = JSON.parse(await fs.readFile(exportedPath!, 'utf8'));
    expect(exportedJson.app).toBe('basic-english');
    expect(exportedJson.schemaVersion).toBe(1);
    expect(exportedJson.storyProgress['under-the-chair'].sentence).toBe('My bag is under the desk.');

    // Simulate an incoming backup from a second device that completed Day 1 and saved another story sentence
    const otherDeviceBackup = {
      schemaVersion: 1,
      app: 'basic-english',
      exportedAt: '2026-12-21T18:00:00.000Z',
      database: {
        dayProgress: [
          {
            id: 'day-001',
            dayId: 'day-001',
            status: 'completed',
            currentStep: 'done',
            completedStepIds: ['words', 'patterns', 'output'],
            startedAt: '2026-12-21T17:30:00.000Z',
            completedAt: '2026-12-21T17:55:00.000Z',
            updatedAt: '2026-12-21T17:55:00.000Z',
            contentVersion: '1.2.0',
          },
        ],
        userOutputs: [
          {
            id: 'output-day-001',
            dayId: 'day-001',
            text: 'My name is Chen. I am from China.',
            sentenceCount: 2,
            selfRating: 'easy',
            checklist: {
              usedTargetPattern: true,
              usedLessonWords: true,
              hasSubjects: true,
              meaningIsClear: true,
            },
            updatedAt: '2026-12-21T17:54:00.000Z',
          },
        ],
      },
      storyProgress: {
        'open-the-box': {
          read: true,
          sentence: 'Please open that wooden box.',
          pageIndex: 4,
          lastOpenedAt: '2026-12-21T17:20:00.000Z',
        },
      },
      dictationSessions: {},
      preferences: {},
    };

    const fileInput = page.getByLabel('Choose backup file');
    await fileInput.setInputFiles({
      name: 'laptop-backup.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(otherDeviceBackup), 'utf8'),
    });

    await expect(
      page.getByText('Backup merged: 1 completed day, 2 stories read, 3 saved expressions.'),
    ).toBeVisible();
    await expect(page.getByText('Completed days: 1')).toBeVisible();
    await expect(page.getByText('My bag is under the desk.')).toBeVisible();
    await expect(page.getByText('Please open that wooden box.')).toBeVisible();
    await expect(page.getByText('My name is Chen. I am from China.')).toBeVisible();
  });
});
