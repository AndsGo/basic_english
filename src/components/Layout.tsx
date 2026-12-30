import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from './ui/Button';
import { isImeComposing, isTextEntryTarget } from '../utils/interaction';

export type TabId = 'today' | 'course' | 'review' | 'words' | 'me';

const tabs: Array<{ id: TabId; label: string; shortcut: string }> = [
  { id: 'today', label: 'Today', shortcut: 'Alt+1' },
  { id: 'course', label: 'Course', shortcut: 'Alt+2' },
  { id: 'review', label: 'Review', shortcut: 'Alt+3' },
  { id: 'words', label: 'Words', shortcut: 'Alt+4' },
  { id: 'me', label: 'Me', shortcut: 'Alt+5' },
];

const shortcutGroups: Array<{ title: string; items: Array<{ keys: string; action: string }> }> = [
  {
    title: 'Navigation',
    items: [
      { keys: 'Alt + 1..5', action: 'Switch Today, Course, Review, Words, Me' },
      { keys: '?', action: 'Open or close keyboard shortcuts' },
      { keys: 'Esc', action: 'Close open dialog, menu, or story reader' },
    ],
  },
  {
    title: 'Today & Quizzes',
    items: [
      { keys: 'Ctrl / Cmd + Enter', action: 'Continue to next step when complete' },
      { keys: '1 – 4', action: 'Choose an option in multiple-choice questions' },
      { keys: 'Backspace', action: 'Undo last placed word in sentence order' },
    ],
  },
  {
    title: 'Flashcards & Stories',
    items: [
      { keys: 'Space / ↑ ↓', action: 'Flip flashcard (or click card surface)' },
      { keys: '← / → (or Space / Enter)', action: 'Turn flashcard or story page' },
      { keys: 'R / S', action: 'Replay current word, story page, or question (normal / slow)' },
      { keys: '1 / 2', action: 'Mark flashcard review/known, or answer story check' },
      { keys: 'Enter / Ctrl + Enter', action: 'Save your story sentence / Listen to your sentence' },
      { keys: 'D', action: 'Open dictation from flashcards or story check' },
    ],
  },
  {
    title: 'Dictation',
    items: [
      { keys: 'Enter', action: 'Check answer, next item, or continue next round' },
      { keys: 'Ctrl / Cmd + Enter', action: 'Replay dictation audio' },
      { keys: 'Ctrl / Cmd + Shift + Enter', action: 'Play dictation audio slowly' },
      { keys: 'Alt + Enter', action: 'Play word in example sentence' },
      { keys: 'R / S / E (after check)', action: 'Replay normal / slow / example audio' },
      { keys: '1 / 2 (after check or summary)', action: 'Add to review (or missed words) / Mark known' },
      { keys: 'Esc', action: 'Close story context or exit dictation' },
    ],
  },
];

interface LayoutProps {
  activeTab: TabId;
  onTabChange: (tab: TabId) => void;
  onTabPrefetch?: (tab: TabId) => void;
  reviewCount?: number;
  children: ReactNode;
}

export function Layout({ activeTab, onTabChange, onTabPrefetch, reviewCount, children }: LayoutProps) {
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (shortcutsOpen) {
      closeButtonRef.current?.focus();
    }
  }, [shortcutsOpen]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (isImeComposing(event)) return;

      if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
        const index = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5'].indexOf(event.code);
        const keyIndex = index >= 0 ? index : ['1', '2', '3', '4', '5'].indexOf(event.key);
        if (keyIndex >= 0 && tabs[keyIndex]) {
          event.preventDefault();
          setShortcutsOpen(false);
          onTabChange(tabs[keyIndex].id);
          return;
        }
      }

      if (event.key === 'Escape') {
        if (shortcutsOpen) {
          event.preventDefault();
          setShortcutsOpen(false);
          triggerRef.current?.focus();
          return;
        }
        const openLessonSteps = document.querySelector<HTMLDetailsElement>('details.lesson-steps[open]');
        if (openLessonSteps) {
          event.preventDefault();
          openLessonSteps.open = false;
          openLessonSteps.querySelector('summary')?.focus();
        }
        return;
      }

      if (
        event.key === '?' &&
        !event.ctrlKey &&
        !event.altKey &&
        !event.metaKey &&
        !isTextEntryTarget(event.target)
      ) {
        event.preventDefault();
        setShortcutsOpen((open) => !open);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onTabChange, shortcutsOpen]);

  return (
    <div className="layout">
      <header className="topbar">
        <div className="topbar-brand">
          <div className="topbar-identity">
            <img
              className="topbar-logo"
              src={`${import.meta.env.BASE_URL}favicon-64x64.png`}
              alt=""
              width="40"
              height="40"
              aria-hidden="true"
            />
            <div>
              <p className="eyebrow">52-week course</p>
              <h1>Basic English</h1>
            </div>
          </div>
          <button
            ref={triggerRef}
            type="button"
            className="shortcuts-trigger"
            aria-label="Keyboard shortcuts"
            aria-expanded={shortcutsOpen}
            title="Keyboard shortcuts (?)"
            onClick={() => setShortcutsOpen((open) => !open)}
          >
            <kbd>?</kbd>
            <span>Shortcuts</span>
          </button>
        </div>
      </header>
      <main className="page-content">{children}</main>
      <nav className="bottom-nav" aria-label="Main navigation">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            className={tab.id === activeTab ? 'nav-item active' : 'nav-item'}
            aria-pressed={tab.id === activeTab}
            title={`${tab.label} (${tab.shortcut})`}
            onPointerEnter={() => onTabPrefetch?.(tab.id)}
            onFocus={() => onTabPrefetch?.(tab.id)}
            onClick={() => onTabChange(tab.id)}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
              <path d={({ today: 'M3 10 12 3l9 7v11h-6v-7H9v7H3Z', course: 'M4 4h6l2 2 2-2h6v16h-6l-2 2-2-2H4Zm8 2v16', review: 'M4 8a8 8 0 1 1-1 7M4 3v5h5M12 8v5l3 2', words: 'M4 4h16v16H4ZM8 8h8M8 12h8M8 16h5', me: 'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21v-2a8 8 0 0 1 16 0v2' })[tab.id]} />
            </svg>
            <span>{tab.label}</span>
            {tab.id === 'review' && reviewCount ? <span className="nav-badge">{reviewCount}</span> : null}
          </button>
        ))}
      </nav>
      {shortcutsOpen && (
        <div
          className="shortcuts-backdrop"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setShortcutsOpen(false);
              triggerRef.current?.focus();
            }
          }}
        >
          <div className="shortcuts-dialog" role="dialog" aria-modal="true" aria-labelledby="shortcuts-dialog-title">
            <div className="shortcuts-dialog-header">
              <h2 id="shortcuts-dialog-title">Keyboard shortcuts</h2>
              <Button
                ref={closeButtonRef}
                variant="quiet"
                type="button"
                onClick={() => {
                  setShortcutsOpen(false);
                  triggerRef.current?.focus();
                }}
              >
                Close
              </Button>
            </div>
            <div className="shortcuts-grid">
              {shortcutGroups.map((group) => (
                <section key={group.title} className="shortcuts-group">
                  <h3>{group.title}</h3>
                  <dl>
                    {group.items.map((item) => (
                      <div key={item.keys} className="shortcuts-row">
                        <dt><kbd>{item.keys}</kbd></dt>
                        <dd>{item.action}</dd>
                      </div>
                    ))}
                  </dl>
                </section>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
