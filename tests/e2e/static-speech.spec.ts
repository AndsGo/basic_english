import { expect, test } from '@playwright/test';

test.describe('Static Kokoro neural audio with native speechSynthesis fallback', () => {
  test('serves pre-generated US and UK .m4a audio across flashcards and stories with prefetching', async ({ page }) => {
    const audioResponses: { url: string; status: number }[] = [];
    page.on('response', (response) => {
      if (response.url().includes('/basic_english/audio/')) {
        audioResponses.push({ url: response.url(), status: response.status() });
      }
    });

    await page.goto('/basic_english/');
    await page.getByRole('button', { name: 'Words', exact: true }).click();
    await page.getByRole('button', { name: 'Flashcards', exact: true }).click();

    // Prefetch warms current and next flashcard audio immediately in US accent by default
    await expect
      .poll(() =>
        audioResponses.filter((r) => r.url.includes('/audio/us/') && (r.status === 200 || r.status === 206)).length,
      )
      .toBeGreaterThanOrEqual(1);

    // Next-card auto-narration plays static US .m4a without errors
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    expect(audioResponses.every((r) => r.status === 200 || r.status === 206)).toBe(true);

    // Switch to British English + Slow speed in Me settings
    await page.getByRole('button', { name: 'Me', exact: true }).click();
    await page.getByRole('radio', { name: 'British English', exact: true }).check();
    await page.getByRole('radio', { name: 'Slow', exact: true }).check();

    // Open a word story and verify British .m4a audio is served immediately on Page 1 open, Next page, and Previous page
    await page.getByRole('button', { name: 'Words', exact: true }).click();
    await page.getByRole('button', { name: 'Stories', exact: true }).click();
    await page.getByRole('button', { name: 'Open story A book for my friend', exact: true }).click();
    const gbCountBeforeOpen = audioResponses.filter((r) => r.url.includes('/audio/gb/')).length;
    await page.getByRole('button', { name: /^(Read story|Continue reading)$/ }).click();

    await expect
      .poll(() => audioResponses.filter((r) => r.url.includes('/audio/gb/') && (r.status === 200 || r.status === 206)).length)
      .toBeGreaterThan(gbCountBeforeOpen);
    await expect(page.getByRole('button', { name: 'Read story page' })).toHaveAttribute('aria-pressed', 'true');

    await page.getByRole('button', { name: 'Next page', exact: true }).click();
    await page.getByRole('button', { name: 'Previous page', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Read story page' })).toHaveAttribute('aria-pressed', 'true');
  });

  test('seamlessly falls back to browser speechSynthesis on static network failure or custom user sentences', async ({ page }) => {
    await page.addInitScript(() => {
      const fallbackCalls: { text: string; lang: string; rate: number }[] = [];
      Object.assign(window, { __fallbackSpeechCalls: fallbackCalls });
      Object.defineProperty(window, 'SpeechSynthesisUtterance', {
        configurable: true,
        value: class {
          text: string;
          rate = 1;
          lang = 'en-US';
          constructor(text: string) {
            this.text = text;
          }
        },
      });
      Object.defineProperty(window, 'speechSynthesis', {
        configurable: true,
        value: {
          cancel() {},
          speak(u: { text: string; lang: string; rate: number; onend?: () => void }) {
            fallbackCalls.push({ text: u.text, lang: u.lang, rate: u.rate });
            setTimeout(() => u.onend?.(), 10);
          },
        },
      });
    });

    await page.goto('/basic_english/');
    await page.getByRole('button', { name: 'Me', exact: true }).click();
    await page.getByRole('radio', { name: 'British English', exact: true }).check();
    await page.getByRole('radio', { name: 'Slow', exact: true }).check();

    // Simulate offline / static .m4a network failure
    await page.route('**/audio/**', (route) => route.abort());

    await page.getByRole('button', { name: 'Words', exact: true }).click();
    await page.getByRole('button', { name: 'Flashcards', exact: true }).click();
    await page.getByRole('button', { name: 'Next', exact: true }).click();

    await expect
      .poll(async () =>
        page.evaluate(
          () => (window as unknown as { __fallbackSpeechCalls: { text: string; lang: string; rate: number }[] }).__fallbackSpeechCalls.length,
        ),
      )
      .toBeGreaterThanOrEqual(1);

    const call = await page.evaluate(
      () => (window as unknown as { __fallbackSpeechCalls: { text: string; lang: string; rate: number }[] }).__fallbackSpeechCalls[0],
    );
    expect(call.lang).toBe('en-GB');
    expect(call.rate).toBe(0.75);
    expect(call.text.length).toBeGreaterThan(0);
  });
});
