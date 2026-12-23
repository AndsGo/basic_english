import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StudyCardAction } from './StudyCardAction';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('StudyCardAction', () => {
  it('renders nothing when lines contain only whitespace', () => {
    const { container } = render(
      <StudyCardAction eyebrow="Day 1" title="My Name" lines={['   ', '']} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('opens an accessible study card dialog, downloads the card, and closes on Escape', async () => {
    const user = userEvent.setup();
    const createObjectUrl = vi.fn(() => 'blob:study-card');
    const revokeObjectUrl = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: createObjectUrl,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: revokeObjectUrl,
    });
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    render(
      <StudyCardAction
        eyebrow="Story · give"
        title="Can You Give Me the Pen?"
        lines={['Please give me the green book.']}
        highlightWord="give"
        fileSlug="story-give"
      />,
    );

    const openButton = screen.getByRole('button', { name: 'Create study card' });
    await user.click(openButton);

    expect(screen.getByRole('dialog', { name: 'Your study card' })).toBeInTheDocument();
    const previewImg = await screen.findByRole('img', {
      name: /Study card preview: Please give me the green book\./,
    });
    expect(previewImg).toHaveAttribute('src', expect.stringMatching(/^data:image\//));

    const downloadButton = screen.getByRole('button', { name: 'Download card' });
    await user.click(downloadButton);
    expect(createObjectUrl).toHaveBeenCalledTimes(1);
    expect(anchorClick).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status')).toHaveTextContent('Study card saved to your device.');

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Your study card' })).not.toBeInTheDocument();
    expect(openButton).toHaveFocus();
  });
});
