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
  await user.click(screen.getByRole('button', { name: 'Start' }));
  for (const _item of storyDictationItems[giveStory.id]) await user.click(screen.getByRole('button', { name: 'Skip' }));
  expect(screen.getByText(`Up next: ${underStory.title}`)).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Next story' }));
  expect(screen.getByText(underStory.title)).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Start' }));
  await user.type(screen.getByRole('textbox', { name: 'Your answer' }), 'My draft');
  await user.click(screen.getByRole('button', { name: 'Back to stories' }));
  expect(screen.getByRole('button', { name: 'Dictation' })).toHaveAttribute('aria-pressed', 'true');
  await user.click(screen.getByRole('button', { name: `Practise dictation ${underStory.title}` }));
  await user.click(screen.getByRole('button', { name: 'Resume practice' }));
  expect(screen.getByRole('textbox', { name: 'Your answer' })).toHaveValue('My draft');
  for (const _item of storyDictationItems[underStory.id]) await user.click(screen.getByRole('button', { name: 'Skip' }));
  expect(screen.queryByRole('button', { name: 'Next story' })).not.toBeInTheDocument();
  expect(screen.getByText(/You have reached the last story/)).toBeInTheDocument();
  for (const story of [giveStory, underStory]) expect(localStorage.getItem(`basic-english-story-${story.id}-progress`)).toBeNull();
});
