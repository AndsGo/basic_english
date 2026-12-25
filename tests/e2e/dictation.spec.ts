import { expect, test, type Page } from '@playwright/test';
import catalog from '../../src/content/storybookCatalog.json';

async function mockSpeech(page: Page) {
  await page.addInitScript(() => {
    const state = { calls: [] as { text: string; rate: number }[], fail: false };
    Object.assign(window, { dictationSpeech: state });
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { configurable: true, value: class {
      text: string; rate = 1; lang = 'en-US';
      constructor(text: string) { this.text = text; }
    } });
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
      cancel() {},
      speak(utterance: { text: string; rate: number; onend?: () => void; onerror?: () => void }) {
        state.calls.push({ text: utterance.text, rate: utterance.rate });
        setTimeout(() => state.fail ? utterance.onerror?.() : utterance.onend?.(), 0);
      },
    } });
    localStorage.setItem('basic-english-reading-enabled', 'true');
  });
}

async function openWords(page: Page) {
  await page.getByRole('button', { name: 'Words', exact: true }).click();
  await page.getByRole('button', { name: 'Flashcards', exact: true }).click();
  await page.getByRole('button', { name: 'Dictation', exact: true }).click();
}

async function openStory(page: Page) {
  await page.getByRole('button', { name: 'Words', exact: true }).click();
  await page.getByRole('button', { name: 'Stories', exact: true }).click();
  await page.getByRole('button', { name: 'Open story A book for my friend', exact: true }).click();
  await page.getByRole('button', { name: /^(Read story|Continue reading)$/ }).click();
  for (let index = 0; index < 3 && await page.getByRole('button', { name: 'Next page', exact: true }).count(); index++) {
    await page.getByRole('button', { name: 'Next page', exact: true }).click();
  }
  if (await page.getByRole('button', { name: 'Finish story', exact: true }).count()) {
    await page.getByRole('button', { name: 'Finish story', exact: true }).click();
  }
  await page.getByRole('button', { name: 'Practice dictation', exact: true }).click();
}

async function learningRecords(page: Page) {
  return page.evaluate(async () => {
    const databases = await indexedDB.databases();
    const records: Record<string, unknown> = {};
    for (const database of databases) {
      if (!database.name) continue;
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(database.name!);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      for (const store of Array.from(db.objectStoreNames)) {
        records[`${database.name}/${store}`] = await new Promise((resolve, reject) => {
          const request = db.transaction(store).objectStore(store).getAll();
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
      }
      db.close();
    }
    return records;
  });
}

test.beforeEach(async ({ page }) => { await mockSpeech(page); });

test('word practice completes, retries the same items, and keeps learning records independent', async ({ page }) => {
  await page.goto('/basic_english/');
  await openWords(page);
  const before = await learningRecords(page);
  const practice = page.getByRole('region', { name: 'Dictation practice' });
  await expect(practice.getByText('Word 1 of 10', { exact: true })).toBeVisible();
  await expect(practice.getByRole('textbox', { name: 'Your answer' })).toBeFocused();
  await expect(practice.locator('.dictation-picture')).toBeVisible();
  await expect(practice.locator('.phonetic-text')).toHaveCount(0);
  await practice.getByRole('textbox', { name: 'Your answer' }).fill('deliberately incorrect');
  await practice.getByRole('button', { name: 'Check answer', exact: true }).click();
  await expect(practice.getByText(/You have one more try/)).toBeVisible();
  await practice.getByRole('button', { name: 'Show answer', exact: true }).click();
  await practice.getByRole('button', { name: 'Next', exact: true }).click();
  for (let index = 0; index < 9; index++) await practice.getByRole('button', { name: 'Skip', exact: true }).click();
  await expect(practice.getByRole('heading', { name: 'Practice complete' })).toBeVisible();
  await expect(practice.getByText('1 answer shown', { exact: true })).toBeVisible();
  await expect(practice.getByText('9 skipped', { exact: true })).toBeVisible();
  await expect(practice.getByRole('button', { name: 'Practice these 10 again' })).toBeFocused();
  await expect(practice.getByRole('button', { name: 'Next 10 words' })).toBeVisible();
  expect(await learningRecords(page)).toEqual(before);
  await page.keyboard.press('Enter');
  await expect(practice.getByText('Word 1 of 10', { exact: true })).toBeVisible();
  for (let index = 0; index < 10; index++) await practice.getByRole('button', { name: 'Skip', exact: true }).click();
  await expect(practice.getByText('Original practice: 0 of 10 correct on the first try.')).toBeVisible();
});

test('story practice resumes after a failed attempt and returns from context without changing story results', async ({ page }) => {
  await page.goto('/basic_english/');
  await openStory(page);
  const practice = page.getByRole('region', { name: 'Dictation practice' });
  await practice.getByRole('textbox', { name: 'Your answer' }).fill('My draft to keep');
  await practice.getByRole('button', { name: 'Check answer', exact: true }).click();
  await page.reload();
  await openStory(page);
  await expect(practice.getByRole('textbox', { name: 'Your answer' })).toHaveValue('My draft to keep');
  await expect(practice.getByText(/You have one more try/)).toBeVisible();
  const story = catalog.find(entry => entry.wordId === 'give')!;
  const key = `basic-english-story-${story.id}-progress`;
  const before = await page.evaluate(key => localStorage.getItem(key), key);
  const recordsBefore = await learningRecords(page);
  await practice.getByRole('textbox', { name: 'Your answer' }).fill('Another wrong answer');
  await practice.getByRole('button', { name: 'Check answer', exact: true }).click();
  await expect(practice.getByText('Answer shown. Listen and compare.')).toBeVisible();
  await practice.getByRole('button', { name: 'Read this page', exact: true }).click();
  await expect(practice.getByRole('heading', { name: 'Story context' })).toBeVisible();
  await practice.getByRole('button', { name: 'Return to dictation' }).click();
  await expect(practice.getByRole('textbox', { name: 'Your answer' })).toHaveValue('Another wrong answer');
  expect(await page.evaluate(key => localStorage.getItem(key), key)).toBe(before);
  expect(await learningRecords(page)).toEqual(recordsBefore);
});

test('playback and storage failures preserve the draft and do not use an attempt', async ({ page }) => {
  await page.goto('/basic_english/');
  await openWords(page);
  const practice = page.getByRole('region', { name: 'Dictation practice' });
  await page.route('**/audio/**', route => route.abort());
  await page.evaluate(() => {
    (window as unknown as { dictationSpeech: { fail: boolean } }).dictationSpeech.fail = true;
    Storage.prototype.setItem = () => { throw new DOMException('Full', 'QuotaExceededError'); };
  });
  await practice.getByRole('textbox', { name: 'Your answer' }).fill('Still here');
  await practice.getByRole('button', { name: 'Play audio', exact: true }).click();
  await expect(practice.getByText(/Audio could not play/)).toBeVisible();
  await expect(practice.getByText(/Kept for this visit/)).toBeVisible();
  await expect(practice.getByRole('textbox', { name: 'Your answer' })).toHaveValue('Still here');
  await practice.getByRole('button', { name: 'Check answer', exact: true }).click();
  await expect(practice.getByText(/You have one more try/)).toBeVisible();
});

test('dictation layouts fit required widths, themes, and Chinese help', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  for (const width of testInfo.project.name === 'chromium' ? [1440] : [390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    for (const theme of ['light', 'dark']) for (const chinese of [false, true]) {
      await page.goto('/basic_english/');
      await page.getByRole('button', { name: 'Me', exact: true }).click();
      await page.getByRole('radio', { name: theme === 'light' ? 'Light' : 'Dark', exact: true }).check();
      await page.getByRole('switch', { name: 'Show Chinese help' }).setChecked(chinese);
      await openWords(page);
      const practice = page.getByRole('region', { name: 'Dictation practice' });
      const restartWord = practice.getByRole('button', { name: 'Restart practice', exact: true });
      if (await restartWord.count()) await restartWord.click();
      await practice.getByRole('textbox', { name: 'Your answer' }).fill('A long answer that should wrap comfortably on the narrow screen.');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`word-answer-${width}-${theme}-${chinese}.png`), fullPage: true });
      await practice.getByRole('button', { name: 'Show answer', exact: true }).click();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`word-feedback-${width}-${theme}-${chinese}.png`), fullPage: true });
      await practice.getByRole('button', { name: 'Next', exact: true }).click();
      for (let index = 0; index < 9; index++) await practice.getByRole('button', { name: 'Skip', exact: true }).click();
      await expect(practice.getByRole('heading', { name: 'Practice complete' })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`word-summary-${width}-${theme}-${chinese}.png`), fullPage: true });
      await practice.getByRole('button', { name: 'Back to Flashcards', exact: true }).click();
      await page.getByRole('button', { name: 'Stories', exact: true }).click();
      await page.getByRole('button', { name: 'Dictation', exact: true }).click();
      await page.screenshot({ path: testInfo.outputPath(`dictation-catalog-${width}-${theme}-${chinese}.png`), fullPage: true });
      await page.getByRole('button', { name: 'Practise dictation A book for my friend', exact: true }).click();
      const restartStory = practice.getByRole('button', { name: 'Restart practice', exact: true });
      if (await restartStory.count()) await restartStory.click();
      await practice.getByRole('textbox', { name: 'Your answer' }).fill('A long sentence in the story input. Another line of words for checking the layout.');
      await practice.getByRole('button', { name: 'Show answer', exact: true }).click();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`story-feedback-${width}-${theme}-${chinese}.png`), fullPage: true });
    }
  }
  expect(errors).toEqual([]);
});

test('catalog dictation continues to the next story without reading completion', async ({ page }) => {
  await page.goto('/basic_english/');
  await page.getByRole('button', { name: 'Words', exact: true }).click();
  await page.getByRole('button', { name: 'Stories', exact: true }).click();
  await page.getByRole('button', { name: 'Dictation', exact: true }).click();
  await page.getByRole('button', { name: 'Practise dictation A book for my friend', exact: true }).click();
  const practice = page.getByRole('region', { name: 'Dictation practice' });
  for (let index = 0; index < 4; index++) await practice.getByRole('button', { name: 'Skip', exact: true }).click();
  await expect(practice.getByRole('heading', { name: 'Practice complete' })).toBeVisible();
  const previous = await page.getByRole('combobox', { name: 'Choose a story' }).inputValue();
  await expect(practice.getByRole('button', { name: 'Practice these 4 again', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(practice.getByRole('button', { name: 'Next story', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(practice.getByText('Page 1 of 4', { exact: true })).toBeVisible();
  await expect(practice.getByRole('textbox', { name: 'Your answer' })).toBeFocused();
  const next = await page.getByRole('combobox', { name: 'Choose a story' }).inputValue();
  expect(next).not.toBe(previous);
  expect(await page.evaluate(ids => ids.map(id => localStorage.getItem(`basic-english-story-${id}-progress`)), [previous, next])).toEqual([null, null]);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Dictation', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('Week 1 dictation includes every full page and finishes only after page four', async ({ page }) => {
  const story = catalog.find(entry => entry.id === 'story-01-friend')!;
  await page.goto('/basic_english/');
  await page.getByRole('button', { name: 'Words', exact: true }).click();
  await page.getByRole('button', { name: 'Stories', exact: true }).click();
  await page.getByRole('button', { name: 'Dictation', exact: true }).click();
  await page.getByRole('button', { name: `Practise dictation ${story.title}`, exact: true }).click();
  const practice = page.getByRole('region', { name: 'Dictation practice' });
  for (const [index, source] of story.pages.entries()) {
    await expect(practice.getByText(`Page ${index + 1} of 4`, { exact: true })).toBeVisible();
    await practice.getByRole('textbox', { name: 'Your answer' }).fill(source.text);
    await practice.getByRole('textbox', { name: 'Your answer' }).press('Enter');
    await expect(practice.getByText('Correct. You heard it clearly.')).toBeVisible();
    await page.keyboard.press('Enter');
  }
  await expect(practice.getByRole('heading', { name: 'Practice complete' })).toBeVisible();
  await expect(practice.getByText('4 correct on the first try')).toBeVisible();
  await expect(practice.getByRole('button', { name: 'Next story', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: `Practise dictation ${story.title}`, exact: true })).toContainText('★ Mastered');
});

test('Smart 10 word memory session runs recognize-then-spell keyboard loop and updates List mastery', async ({ page }) => {
  await page.goto('/basic_english/');
  await page.getByRole('button', { name: 'Words', exact: true }).click();

  const dashboard = page.getByLabel('Word training dashboard');
  await expect(dashboard).toBeVisible();
  await dashboard.getByRole('button', { name: 'Start 10-word session' }).click();

  const preview = page.getByLabel('New word preview');
  await expect(preview).toBeVisible();
  const firstWord = (await preview.locator('h3 > span').first().textContent())?.trim() ?? '';
  expect(firstWord.length).toBeGreaterThan(0);

  // Advance through all 10 new-word preview cards using Enter alone, then enter Step 2 Dictation
  for (let i = 0; i < 10; i++) {
    await page.keyboard.press('Enter');
  }

  const practice = page.getByRole('region', { name: 'Dictation practice' });
  await expect(practice.getByText('Word 1 of 10', { exact: true })).toBeVisible();
  await expect(practice.getByRole('textbox', { name: 'Your answer' })).toBeFocused();

  // Spell word 1 right on first try, then skip remaining 9 to verify level-up + tomorrow scheduling
  await practice.getByRole('textbox', { name: 'Your answer' }).fill(firstWord);
  await page.keyboard.press('Enter');
  await expect(practice.getByText('Correct. You heard it clearly.')).toBeVisible();
  await page.keyboard.press('Enter');
  for (let i = 0; i < 9; i++) {
    await practice.getByRole('button', { name: 'Skip', exact: true }).click();
  }

  await expect(practice.getByLabel('Memory progress changes')).toContainText('Leveled up (1)');
  await expect(practice.getByLabel('Memory progress changes')).toContainText('Scheduled for tomorrow (9)');

  // Check List mode shows real mastery stage and 100% (1/1) accuracy on the first word
  await page.getByRole('button', { name: 'List', exact: true }).click();
  const firstCard = page.locator('.word-bank-item').first();
  await expect(firstCard).toContainText('Learning');
  await expect(firstCard).toContainText('100% (1/1)');
});

test('dictation supports focus, forced colors, and doubled text at 320px', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
  await page.goto('/basic_english/');
  await openWords(page);
  const practice = page.getByRole('region', { name: 'Dictation practice' });
  await expect(practice.getByRole('textbox', { name: 'Your answer' })).toBeFocused();
  expect(await practice.locator('p').first().evaluate(element => getComputedStyle(element).fontFamily)).toContain('sans-serif');
  // Snapshot computed sizes first so nested elements double once, not cumulatively.
  await page.evaluate(() => {
    const sizes = Array.from(document.querySelectorAll<HTMLElement>('body *')).map(element => ({ element, size: parseFloat(getComputedStyle(element).fontSize) }));
    for (const { element, size } of sizes) element.style.fontSize = `${size * 2}px`;
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await practice.getByRole('button', { name: 'Check answer', exact: true }).click();
  await expect(practice.getByText('Type what you hear, or choose Skip.')).toBeVisible();
  const skip = practice.getByRole('button', { name: 'Skip', exact: true });
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const skipBox = await skip.boundingBox();
  const navBox = await page.getByRole('navigation', { name: 'Main navigation' }).boundingBox();
  expect(skipBox!.y + skipBox!.height).toBeLessThanOrEqual(navBox!.y);
  await page.screenshot({ path: testInfo.outputPath('dictation-forced-colors-200-text.png'), fullPage: true });
  await page.screenshot({ path: testInfo.outputPath('dictation-forced-colors-bottom.png') });
  await skip.click();
  await expect(practice.getByText('Word 2 of 10', { exact: true })).toBeVisible();
});
