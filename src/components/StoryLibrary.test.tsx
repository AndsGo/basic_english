import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { StoryLibrary } from './StoryLibrary';
import { basicEnglishCourse } from '../content/course';
import { giveStory, underStory } from '../content/wordStories';
import { storyDictationItems } from '../content/dictation';
import { SpeechProvider } from '../speech/SpeechProvider';

afterEach(() => { cleanup(); localStorage.clear(); vi.restoreAllMocks(); });
it('starts dictation from the catalog and continues in order without writing reading progress', async () => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  const user = userEvent.setup();
  render(<SpeechProvider enabled rate="normal" service={{ isSupported: () => true, speak: () => ({ text: '', lang: 'en-US', rate: 1 }), stop: vi.fn() }}>
    <StoryLibrary stories={[giveStory, underStory]} words={basicEnglishCourse.words} showChineseHelp onReview={vi.fn()} />
  </SpeechProvider>);
  await user.click(screen.getByRole('button', { name: 'Dictation' }));
  await user.click(screen.getByRole('button', { name: `Practise dictation ${giveStory.title}` }));
  expect(screen.queryByRole('button', { name: 'Finish story' })).not.toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: 'Your answer' })).toHaveFocus();
  for (const _item of storyDictationItems[giveStory.id]) await user.click(screen.getByRole('button', { name: 'Skip' }));
  expect(screen.getByText(`Up next: ${underStory.title}`)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Practice these 4 again' })).toHaveFocus();
  // Tab + Enter skips retry directly to Next story and auto-starts page 1
  await user.tab();
  expect(screen.getByRole('button', { name: 'Next story' })).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(screen.getByText(underStory.title)).toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: 'Your answer' })).toHaveFocus();
  await user.type(screen.getByRole('textbox', { name: 'Your answer' }), 'My draft');
  await user.keyboard('{Escape}');
  expect(screen.getByRole('button', { name: 'Dictation' })).toHaveAttribute('aria-pressed', 'true');
  await user.click(screen.getByRole('button', { name: `Practise dictation ${underStory.title}` }));
  expect(screen.getByRole('textbox', { name: 'Your answer' })).toHaveValue('My draft');
  expect(screen.getByRole('textbox', { name: 'Your answer' })).toHaveFocus();
  for (const _item of storyDictationItems[underStory.id]) await user.click(screen.getByRole('button', { name: 'Skip' }));
  expect(screen.queryByRole('button', { name: 'Next story' })).not.toBeInTheDocument();
  expect(screen.getByText(/You have reached the last story/)).toBeInTheDocument();
  for (const story of [giveStory, underStory]) expect(localStorage.getItem(`basic-english-story-${story.id}-progress`)).toBeNull();
});

it('supports zero-mouse keyboard shortcuts on Before reading (auto-focus Read story, R/S word audio, Esc back, Enter to start)', async () => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  const speak = vi.fn(() => ({ text: '', lang: 'en-US', rate: 1 }));
  const user = userEvent.setup();
  render(<SpeechProvider enabled rate="normal" service={{ isSupported: () => true, speak, stop: vi.fn() }}>
    <StoryLibrary stories={[giveStory, underStory]} words={basicEnglishCourse.words} showChineseHelp={false} onReview={vi.fn()} />
  </SpeechProvider>);

  const cover = screen.getByRole('button', { name: `Open story ${giveStory.title}` });
  await user.click(cover);
  const readButton = screen.getByRole('button', { name: 'Read story' });
  expect(readButton).toHaveFocus();

  await user.keyboard('r');
  expect(speak).toHaveBeenLastCalledWith('give', 'normal', 'en-US');
  await user.keyboard('s');
  expect(speak).toHaveBeenLastCalledWith('give', 'slow', 'en-US');

  await user.keyboard('{Escape}');
  expect(screen.getByRole('button', { name: `Open story ${giveStory.title}` })).toHaveFocus();

  await user.keyboard('{Enter}');
  expect(screen.getByRole('button', { name: 'Read story' })).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(screen.getByText('1 / 4')).toBeInTheDocument();
});
