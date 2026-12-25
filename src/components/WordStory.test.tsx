import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { basicEnglishCourse } from '../content/course';
import { SpeechProvider } from '../speech/SpeechProvider';
import { WordStory } from './WordStory';
import { giveStory, wordStories } from '../content/wordStories';

const service = { isSupported: () => true, speak: vi.fn(() => null), stop: vi.fn() };
afterEach(() => { cleanup(); localStorage.clear(); vi.clearAllMocks(); });

function setup(showChineseHelp = false, enabled = true, story = giveStory) {
  return render(<SpeechProvider enabled={enabled} rate="slow" service={service}>
    <WordStory words={basicEnglishCourse.words} showChineseHelp={showChineseHelp} story={story} />
  </SpeechProvider>);
}

it('offers dictation before comprehension and preserves story records across context and exit', async () => {
  const user = userEvent.setup();
  setup(true);
  for (let index = 0; index < 3; index++) await user.click(screen.getByRole('button', { name: 'Next page' }));
  await user.click(screen.getByRole('button', { name: 'Finish story' }));
  const key = 'basic-english-story-give-a-book-progress';
  const before = localStorage.getItem(key);
  await user.keyboard('d');
  expect(screen.queryByText(giveStory.pages[0].text)).not.toBeInTheDocument();
  expect(screen.queryByText('我的朋友没有书。')).not.toBeInTheDocument();
  expect(screen.getByRole('img')).toHaveAttribute('src', giveStory.pages[0].image);
  expect(screen.queryByText('Reading help')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Show answer' }));
  await user.click(screen.getByRole('button', { name: 'Read this page' }));
  expect(screen.getByText(giveStory.pages[0].text)).toBeInTheDocument();
  expect(screen.getByRole('img')).toBeInTheDocument();
  service.speak.mockClear();
  await user.keyboard('{Escape}');
  expect(service.speak).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Next' })).toHaveFocus();
  expect(screen.getByText('Answer shown. Listen and compare.')).toBeInTheDocument();
  expect(localStorage.getItem(key)).toBe(before);
  await user.keyboard('{Escape}');
  expect(localStorage.getItem(key)).toBe(before);
  expect(screen.getByRole('heading', { name: 'Your turn' })).toBeInTheDocument();
  expect(screen.queryByRole('textbox', { name: 'Your sentence' })).not.toBeInTheDocument();
});

it('retains an unsaved expression and comprehension answer while practicing dictation', async () => {
  const user = userEvent.setup();
  setup();
  for (let index = 0; index < 3; index++) await user.click(screen.getByRole('button', { name: 'Next page' }));
  await user.click(screen.getByRole('button', { name: 'Finish story' }));
  await user.click(screen.getByRole('button', { name: giveStory.check.options[giveStory.check.correctIndex] }));
  await user.type(screen.getByRole('textbox', { name: 'Your sentence' }), 'I give a cup.');
  const before = localStorage.getItem('basic-english-story-give-a-book-progress');
  await user.click(screen.getByRole('button', { name: 'Practice dictation' }));
  await user.click(screen.getByRole('button', { name: 'Skip' }));
  await user.click(screen.getByRole('button', { name: 'Skip' }));
  await user.click(screen.getByRole('button', { name: 'Back to Your turn' }));
  expect(screen.getByRole('textbox', { name: 'Your sentence' })).toHaveValue('I give a cup.');
  expect(screen.getByRole('status')).toHaveTextContent(giveStory.check.success);
  expect(localStorage.getItem('basic-english-story-give-a-book-progress')).toBe(before);
});

it('automatically reads the first page on open, reads previous and next pages on navigation, and keeps Chinese help optional', async () => {
  const user = userEvent.setup();
  setup();
  expect(screen.queryByText('我有一本书。我的朋友在这里。')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled();
  expect(service.speak).toHaveBeenLastCalledWith('I have a book. My friend is here.', 'slow', 'en-US');
  await user.click(screen.getByRole('button', { name: 'Next page' }));
  expect(service.stop).toHaveBeenCalled();
  expect(screen.getByText('My friend has no book.')).toBeInTheDocument();
  expect(service.speak).toHaveBeenLastCalledWith('My friend has no book.', 'slow', 'en-US');
  await user.click(screen.getByRole('button', { name: 'Next page' }));
  expect(service.speak).toHaveBeenLastCalledWith('I give a book to my friend.', 'slow', 'en-US');
  await user.click(screen.getByRole('button', { name: 'Previous page' }));
  expect(screen.getByText('My friend has no book.')).toBeInTheDocument();
  expect(service.speak).toHaveBeenLastCalledWith('My friend has no book.', 'slow', 'en-US');
  await user.keyboard('{ArrowLeft}');
  expect(screen.getByText('1 / 4')).toBeInTheDocument();
  expect(service.speak).toHaveBeenLastCalledWith('I have a book. My friend is here.', 'slow', 'en-US');
});

it.each(wordStories)('automatically reads page 1 on open and page 2 on Next page of $wordId', async (story) => {
  const user = userEvent.setup();
  setup(false, true, story);
  expect(service.speak).toHaveBeenLastCalledWith(story.pages[0].text, 'slow', 'en-US');
  await user.click(screen.getByRole('button', { name: 'Next page' }));
  expect(service.speak).toHaveBeenLastCalledWith(story.pages[1].text, 'slow', 'en-US');
});

it('does not automatically read on open or page turns when speech is disabled', async () => {
  const user = userEvent.setup();
  setup(false, false);
  expect(service.speak).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Next page' }));
  expect(screen.getByText('My friend has no book.')).toBeInTheDocument();
  expect(service.speak).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Previous page' }));
  expect(service.speak).not.toHaveBeenCalled();
});

it('records reading separately, gives retry feedback and supports rereading', async () => {
  const user = userEvent.setup();
  const view = setup(true);
  expect(screen.getByText('我有一本书。我的朋友在这里。')).toBeInTheDocument();
  for (let index = 0; index < 3; index++) await user.click(screen.getByRole('button', { name: 'Next page' }));
  expect(localStorage.getItem('basic-english-story-give-a-book-read')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Finish story' }));
  await user.click(screen.getByRole('button', { name: 'I have the pen.' }));
  expect(screen.getByRole('status')).toHaveTextContent('Look again');
  await user.click(screen.getByRole('button', { name: 'My friend has the pen.' }));
  expect(screen.getByRole('status')).toHaveTextContent(giveStory.check.success);
  expect(screen.getByText('I give a ___ to my friend.')).toBeInTheDocument();
  expect(localStorage.getItem('basic-english-story-give-a-book-read')).toBe('true');
  await user.click(screen.getByRole('button', { name: 'Read again' }));
  expect(screen.getByText('1 / 4')).toBeInTheDocument();
  expect(service.speak).toHaveBeenLastCalledWith('I have a book. My friend is here.', 'slow', 'en-US');
  view.unmount();
  setup();
  expect(screen.getByText(/Week 3.*Read/)).toBeInTheDocument();
});

it('restores the meaning check and saved sentence without marking the word known', async () => {
  const user = userEvent.setup();
  const view = setup();
  for (let index = 0; index < 3; index++) await user.click(screen.getByRole('button', { name: 'Next page' }));
  await user.click(screen.getByRole('button', { name: 'Finish story' }));
  await user.click(screen.getByRole('button', { name: giveStory.check.options[giveStory.check.correctIndex] }));
  await user.type(screen.getByRole('textbox', { name: 'Your sentence' }), 'I give a cup to my friend.');
  await user.click(screen.getByRole('button', { name: 'Save my sentence' }));
  view.unmount();
  setup();
  expect(screen.getByRole('heading', { name: 'Your turn' })).toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: 'Your sentence' })).toHaveValue('I give a cup to my friend.');
  expect(screen.getByRole('status')).toHaveTextContent(giveStory.check.success);
  expect(JSON.parse(localStorage.getItem('basic-english-story-give-a-book-progress')!).answer.correct).toBe(true);
});

it('provides readable records outside the illustration', () => {
  const record = { kind: 'record', label: 'Today', lines: ['I clean the table.'], accessibleSummary: 'A record of my work today.' };
  setup(false, true, { ...giveStory, pages: giveStory.pages.map(page => ({ ...page, semanticText: record })) });
  expect(screen.getByRole('complementary', { name: record.accessibleSummary })).toHaveTextContent('I clean the table.');
});

it('keeps read flags saved before the progress format was added', () => {
  localStorage.setItem('basic-english-story-give-a-book-read', 'true');
  setup();
  expect(screen.getByText(/Week 3.*Read/)).toBeInTheDocument();
});

it('resumes the saved page and reads it aloud without prematurely marking the story read', async () => {
  const user = userEvent.setup();
  const view = setup();
  await user.click(screen.getByRole('button', { name: 'Next page' }));
  view.unmount();
  vi.clearAllMocks();
  setup();
  expect(screen.getByText('2 / 4')).toBeInTheDocument();
  expect(screen.getByText(giveStory.pages[1].text)).toBeInTheDocument();
  expect(service.speak).toHaveBeenLastCalledWith(giveStory.pages[1].text, 'slow', 'en-US');
  expect(localStorage.getItem('basic-english-story-give-a-book-read')).toBeNull();
});

it.each([-1, 99, '2'])('starts at page one when the stored page is invalid: %s', pageIndex => {
  localStorage.setItem('basic-english-story-give-a-book-progress', JSON.stringify({ read: false, pageIndex }));
  setup();
  expect(screen.getByText('1 / 4')).toBeInTheDocument();
});

it('supports ArrowLeft/Right, R, 1-3, Escape shortcuts, horizontal swipe, and Next story CTA on Your turn', async () => {
  const user = userEvent.setup();
  const onExitStory = vi.fn();
  const openNextStory = vi.fn();
  render(
    <SpeechProvider enabled rate="slow" service={service}>
      <WordStory
        words={basicEnglishCourse.words}
        showChineseHelp={false}
        story={giveStory}
        onExitStory={onExitStory}
        nextStory={{ title: 'Where is my bag?', open: openNextStory }}
      />
    </SpeechProvider>,
  );

  // ArrowRight advances to page 2
  await user.keyboard('{ArrowRight}');
  expect(screen.getByText('2 / 4')).toBeInTheDocument();

  // Horizontal swipe left advances to page 3
  const spread = screen.getByRole('region', { name: 'Story content' });
  fireEvent.touchStart(spread, { touches: [{ clientX: 250, clientY: 200 }] });
  fireEvent.touchEnd(spread, { changedTouches: [{ clientX: 120, clientY: 205 }] });
  expect(screen.getByText('3 / 4')).toBeInTheDocument();

  // ArrowRight -> page 4 -> Your turn
  await user.keyboard('{ArrowRight}');
  await user.keyboard('{ArrowRight}');
  expect(screen.getByRole('heading', { name: 'Your turn' })).toBeInTheDocument();

  // Number key selects check option
  await user.keyboard(String(giveStory.check.correctIndex + 1));
  expect(screen.getByRole('status')).toHaveTextContent(giveStory.check.success);

  // Next story CTA works alongside Read again
  expect(screen.getByRole('button', { name: 'Read again' })).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Next story' }));
  expect(openNextStory).toHaveBeenCalledTimes(1);

  // Escape exits story reader when no details or input is focused
  await user.keyboard('{Escape}');
  expect(onExitStory).toHaveBeenCalledTimes(1);
});

it('completes the full story reading, question narration, sentence writing, and Next story transition via keyboard alone', async () => {
  const user = userEvent.setup();
  const openNextStory = vi.fn();
  render(
    <SpeechProvider enabled rate="normal" service={service}>
      <WordStory
        words={basicEnglishCourse.words}
        showChineseHelp={false}
        story={giveStory}
        nextStory={{ title: 'Where is my bag?', open: openNextStory }}
      />
    </SpeechProvider>,
  );

  // S plays current page slowly; Space and Enter advance pages
  await user.keyboard('s');
  expect(service.speak).toHaveBeenLastCalledWith(giveStory.pages[0].text, 'slow', 'en-US');
  await user.keyboard(' ');
  expect(screen.getByText('2 / 4')).toBeInTheDocument();
  await user.keyboard('{Enter}');
  expect(screen.getByText('3 / 4')).toBeInTheDocument();
  await user.keyboard('{ArrowRight}');
  expect(screen.getByText('4 / 4')).toBeInTheDocument();

  // Advancing from Page 4 to Your turn automatically speaks the question prompt
  service.speak.mockClear();
  await user.keyboard('{Enter}');
  expect(screen.getByRole('heading', { name: 'Your turn' })).toBeInTheDocument();
  expect(service.speak).toHaveBeenLastCalledWith(giveStory.check.prompt, 'normal', 'en-US');

  // Selecting the correct option via number key auto-focuses Your sentence textarea
  await user.keyboard(String(giveStory.check.correctIndex + 1));
  const sentenceBox = screen.getByRole('textbox', { name: 'Your sentence' });
  expect(sentenceBox).toHaveFocus();

  // Type sentence, Ctrl+Enter reads own sentence, Enter saves and focuses Next story, Enter opens next story
  await user.type(sentenceBox, 'I give tea to my friend.');
  service.speak.mockClear();
  await user.keyboard('{Control>}{Enter}{/Control}');
  expect(service.speak).toHaveBeenLastCalledWith('I give tea to my friend.', 'normal', 'en-US');
  await user.keyboard('{Enter}');
  expect(screen.getByText('Saved on this device.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Next story' })).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(openNextStory).toHaveBeenCalledOnce();
});
