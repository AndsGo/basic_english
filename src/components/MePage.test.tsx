import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { basicEnglishCourse } from '../content/course';
import type { MasteryProgress } from '../domain/mastery';
import type { Course, ScenarioCapability, SceneGoal } from '../domain/types';
import { SpeechProvider } from '../speech/SpeechProvider';
import type { SpeechService } from '../speech/speechService';
import { createIndexedDbProgressRepository } from '../storage/indexedDbProgressRepository';
import type { ProgressRepository } from '../storage/progressRepository';
import { MePage } from './MePage';
import { createCapabilityCheckAttempt } from '../domain/capabilityCheck';

const sceneGoalsByDayId: Record<string, SceneGoal> = {
  'day-001': {
    id: 'self',
    title: 'Self',
    capability: 'I can describe myself.',
    templates: [],
    guidedPrompts: [],
    scenePrompt: '',
    dialoguePrompts: [],
  },
  'day-008': {
    id: 'room',
    title: 'Room',
    capability: 'I can describe my room.',
    templates: [],
    guidedPrompts: [],
    scenePrompt: '',
    dialoguePrompts: [],
  },
};

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

function createMockRepository(overrides: Partial<ProgressRepository> = {}): ProgressRepository {
  return {
    getDayProgress: vi.fn(),
    listDayProgress: vi.fn().mockResolvedValue([]),
    saveDayProgress: vi.fn(),
    saveStepProgress: vi.fn(),
    saveStepCompletion: vi.fn(),
    listStepCompletions: vi.fn(),
    saveExerciseAttempt: vi.fn(),
    listExerciseAttempts: vi.fn(),
    saveSceneRemixAttempt: vi.fn(),
    listSceneRemixAttempts: vi.fn().mockResolvedValue([]),
    saveUserOutput: vi.fn(),
    getUserOutput: vi.fn(),
    listUserOutputs: vi.fn().mockResolvedValue([]),
    savePictureDescription: vi.fn(),
    getPictureDescription: vi.fn(),
    listPictureDescriptions: vi.fn().mockResolvedValue([]),
    saveWordProgress: vi.fn(),
    listReviewWords: vi.fn(),
    saveReviewItem: vi.fn(),
    listReviewItems: vi.fn().mockResolvedValue([]),
    getReviewItem: vi.fn(),
    saveStudyActivity: vi.fn(),
    listStudyActivities: vi.fn().mockResolvedValue([]),
    saveMasteryProgress: vi.fn(),
    getMasteryProgress: vi.fn(),
    listMasteryProgress: vi.fn().mockResolvedValue([]),
    saveMasteryReviewSession: vi.fn(),
    getMasteryReviewSession: vi.fn(),
    saveReinforcementPracticeSession: vi.fn(),
    getReinforcementPracticeSession: vi.fn(),
    listReinforcementPracticeSessions: vi.fn().mockResolvedValue([]),
    ...overrides,
  };
}

const capabilityCourse: Course = {
  ...basicEnglishCourse,
  weeks: [
    {
      ...basicEnglishCourse.weeks[0],
      days: [
        {
          ...basicEnglishCourse.weeks[0].days[0],
          wordIds: ['name'],
          patternIds: ['i-am'],
        },
      ],
    },
  ],
};

const capability: ScenarioCapability = {
  id: 'introduce-myself',
  title: 'I can introduce myself.',
  description: 'Say my name.',
  unlockedByDayIds: ['day-001'],
  exampleOutputs: ['My name is Li.'],
};

const futureCapability: ScenarioCapability = {
  id: 'describe-my-room',
  title: 'I can describe my room.',
  description: 'Say simple facts about your room.',
  unlockedByDayIds: ['day-008'],
  exampleOutputs: ['This is my room.'],
};

describe('MePage unified capabilities and legacy scene map', () => {
  it('merges capability check attempts into What I Can Say with independent count', async () => {
    const repository = createIndexedDbProgressRepository('me-capability-outcomes');
    await repository.saveCapabilityCheckAttempt!(
      createCapabilityCheckAttempt({
        capabilityId: 'introduce-myself',
        taskId: 'check-self',
        dayId: 'day-001',
        listeningCorrect: true,
        writtenText: 'My name is Li. I am from China. I am a student.',
        usedHints: [],
        meaningComplete: true,
        clarity: 'clear',
        now: '2026-09-25T00:00:00.000Z',
      }),
    );
    await repository.saveCapabilityCheckAttempt!(
      createCapabilityCheckAttempt({
        capabilityId: 'buy-simple-things',
        taskId: 'check-shop',
        dayId: 'day-024',
        listeningCorrect: true,
        writtenText: 'I want bread. Do you have bread? I will take it.',
        usedHints: ['patterns'],
        meaningComplete: true,
        clarity: 'clear',
        now: '2026-09-25T01:00:00.000Z',
      }),
    );

    render(<MePage course={basicEnglishCourse} repository={repository} />);

    expect(await screen.findByText('1 independent')).toBeInTheDocument();
    const capabilitySection = screen
      .getByRole('heading', { name: 'I Can Say' })
      .closest('.capability-outcomes');
    expect(capabilitySection).toHaveTextContent('Introduce yourself');
    expect(capabilitySection).toHaveTextContent('Independent');
    expect(capabilitySection).toHaveTextContent('Buy simple things');
    expect(capabilitySection).toHaveTextContent('With help');
    expect(screen.queryByRole('heading', { name: 'Latest learning' })).not.toBeInTheDocument();
  });

  it('does not render the legacy scene map while progress is loading or on error', async () => {
    const loadingRepo = createMockRepository({
      listDayProgress: vi.fn().mockReturnValue(new Promise(() => {})),
    });

    const view = render(
      <MePage course={basicEnglishCourse} repository={loadingRepo} sceneGoalsByDayId={sceneGoalsByDayId} />,
    );
    expect(screen.queryByText('Scenes I Can Describe')).not.toBeInTheDocument();
    view.unmount();

    const errorRepo = createMockRepository({
      listDayProgress: vi.fn().mockRejectedValue(new Error('load failed')),
    });
    render(<MePage course={basicEnglishCourse} repository={errorRepo} sceneGoalsByDayId={sceneGoalsByDayId} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Progress could not be loaded.');
    expect(screen.queryByText('Scenes I Can Describe')).not.toBeInTheDocument();
  });

  it('highlights completed scenes from completed day outputs in legacy SceneMap fallback', async () => {
    const repository = createIndexedDbProgressRepository('me-scene-map');
    await repository.saveDayProgress({
      id: 'progress-day-001',
      dayId: 'day-001',
      currentStep: 'done',
      status: 'completed',
      completedStepIds: ['review', 'words', 'patterns', 'drills', 'translate', 'output'],
      startedAt: '2026-05-27T00:00:00.000Z',
      completedAt: '2026-05-27T00:00:00.000Z',
      updatedAt: '2026-05-27T00:00:00.000Z',
      contentVersion: '1.2.0',
    });
    await repository.saveUserOutput({
      id: 'output-day-001',
      dayId: 'day-001',
      text: '',
      sentenceCount: 0,
      selfRating: 'ok',
      checklist: {
        usedTargetPattern: true,
        usedLessonWords: true,
        hasSubjects: true,
        meaningIsClear: true,
      },
      scene: {
        sceneId: 'self',
        helpMode: 'template',
        sentences: ['My name is Li.', 'I am from China.', 'I am a student.', 'I study English.'],
        sceneText: 'My name is Li. I am from China.',
        dialogue: 'A: What is your name?\nB: My name is Li.',
      },
      updatedAt: '2026-05-27T00:00:00.000Z',
    });

    const {
      saveCapabilityCheckAttempt: _saveCapabilityCheckAttempt,
      listCapabilityCheckAttempts: _listCapabilityCheckAttempts,
      ...legacyRepository
    } = repository;

    render(
      <MePage course={basicEnglishCourse} repository={legacyRepository} sceneGoalsByDayId={sceneGoalsByDayId} />,
    );

    expect(await screen.findByRole('listitem', { name: /Self Completed/ })).toHaveClass(
      'scene-map-item--completed',
    );
    expect(screen.getByRole('listitem', { name: /Room Next/ })).toBeInTheDocument();
  });

  it('shows status, verified ratio, concrete next action, and folds far-future unstarted capabilities by default', async () => {
    const user = userEvent.setup();
    const records: MasteryProgress[] = [
      {
        id: 'mastery-word-name',
        contentType: 'word',
        contentId: 'name',
        sourceDayId: 'day-001',
        status: 'stable',
        consecutiveCorrect: 2,
        dueAt: '2026-07-25T00:00:00.000Z',
        updatedAt: '2026-07-22T00:00:00.000Z',
      },
      {
        id: 'mastery-pattern-i-am',
        contentType: 'pattern',
        contentId: 'i-am',
        sourceDayId: 'day-001',
        status: 'learning',
        consecutiveCorrect: 1,
        dueAt: '2026-07-23T00:00:00.000Z',
        updatedAt: '2026-07-22T00:00:00.000Z',
      },
    ];
    const thirdCapability: ScenarioCapability = {
      id: 'describe-my-morning',
      title: 'I can describe my morning.',
      description: 'Say morning actions.',
      unlockedByDayIds: ['day-015'],
      exampleOutputs: ['I get up.'],
    };
    const repository = createMockRepository({
      listDayProgress: vi.fn().mockResolvedValue([
        {
          id: 'progress-day-001',
          dayId: 'day-001',
          currentStep: 'done',
          status: 'completed',
          completedStepIds: [],
          updatedAt: '2026-07-22T00:00:00.000Z',
          contentVersion: 'test',
        },
      ]),
      listMasteryProgress: vi.fn().mockResolvedValue(records),
    });

    render(
      <MePage
        course={capabilityCourse}
        repository={repository}
        scenarioCapabilities={[capability, futureCapability, thirdCapability]}
      />,
    );

    expect(await screen.findByText(/Building/)).toBeInTheDocument();
    expect(screen.getByText(/Verified: 1 \/ 2/)).toBeInTheDocument();
    expect(screen.getByText('Review 1 item')).toBeInTheDocument();
    // Next target (day-008) is visible, while far-future (day-015) is folded by default
    expect(screen.getByText('I can describe my room.')).toBeInTheDocument();
    expect(screen.queryByText('I can describe my morning.')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Show all 3 capabilities' }));
    expect(screen.getByText('I can describe my morning.')).toBeInTheDocument();
  });
});

describe('MePage unified My Expressions notebook', () => {
  it('consolidates picture descriptions and formatted lesson outputs into My Expressions with source filters', async () => {
    const user = userEvent.setup();
    const repository = createMockRepository({
      listDayProgress: vi.fn().mockResolvedValue([
        {
          id: 'progress-day-042',
          dayId: 'day-042',
          currentStep: 'done',
          status: 'completed',
          completedStepIds: ['output'],
          startedAt: '2026-06-08T00:00:00.000Z',
          completedAt: '2026-06-08T00:10:00.000Z',
          updatedAt: '2026-06-08T00:10:00.000Z',
          contentVersion: basicEnglishCourse.contentVersion,
        },
      ]),
      listPictureDescriptions: vi.fn().mockResolvedValue([
        {
          id: 'picture-description-day-008',
          dayId: 'day-008',
          taskId: 'picture-day-008-my-room',
          text: 'This is my room. There is a bed. I can see a table.',
          checkedAt: '2026-06-02T00:00:00.000Z',
          feedback: {
            status: 'ready',
            messages: ['Clear enough.'],
            simpleVersion: ['This is my room.'],
          },
          updatedAt: '2026-06-02T00:00:00.000Z',
        },
      ]),
      listUserOutputs: vi.fn().mockResolvedValue([
        {
          id: 'output-day-001',
          dayId: 'day-001',
          text: '',
          sentenceCount: 0,
          selfRating: 'ok',
          checklist: {
            usedTargetPattern: true,
            usedLessonWords: true,
            hasSubjects: true,
            meaningIsClear: true,
          },
          scene: {
            sceneId: 'self',
            helpMode: 'template',
            sentences: ['My name is Li.'],
            sceneText: 'My name is Li. I am from China. I am a student. I study English.',
            dialogue: 'A: What is your name?\nB: My name is Li.',
          },
          updatedAt: '2026-05-27T00:00:00.000Z',
        },
      ]),
    });
    const totalDayCount = basicEnglishCourse.weeks.flatMap((week) => week.days).length;

    render(
      <MePage
        course={basicEnglishCourse}
        repository={repository}
        totalDayCount={totalDayCount}
        pictureDescribeTasksByDayId={{
          'day-008': {
            id: 'picture-day-008-my-room',
            dayId: 'day-008',
            title: 'My Room',
            goal: 'Say what you can see in this room.',
            image: '/room.png',
            targetWords: ['room', 'bed', 'table'],
            suggestedPatterns: ['This is ...'],
            requiredSentenceCount: 3,
            simpleVersion: ['This is my room.'],
          },
        }}
      />,
    );

    expect(await screen.findByText('Completed days: 1')).toBeInTheDocument();
    expect(screen.getByText(`/ ${totalDayCount}`)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'My Expressions' })).toBeInTheDocument();
    expect(screen.getByText('2 saved')).toBeInTheDocument();
    expect(screen.getByText('My Room')).toBeInTheDocument();
    expect(screen.getByText(/Day 8/)).toBeInTheDocument();
    expect(screen.getByText('ready')).toBeInTheDocument();
    // Lesson output formats day-001 as Day 1 rather than raw ID
    expect(screen.getByText(/Day 1/)).toBeInTheDocument();
    expect(screen.queryByText('day-001')).not.toBeInTheDocument();
    expect(
      screen.getByText('My name is Li. I am from China. I am a student. I study English.'),
    ).toBeInTheDocument();
    expect(screen.getByText('A: What is your name? B: My name is Li.')).toBeInTheDocument();

    // Filter by Pictures only
    await user.click(screen.getByRole('button', { name: 'Pictures' }));
    expect(screen.getByText('My Room')).toBeInTheDocument();
    expect(
      screen.queryByText('My name is Li. I am from China. I am a student. I study English.'),
    ).not.toBeInTheDocument();
  });
});

describe('MePage view switch and Settings controls', () => {
  it('switches between All, Progress, and Settings views, disables voice options when reading is off, and previews voice', async () => {
    const user = userEvent.setup();
    const onThemePreferenceChange = vi.fn();
    const onSpeechLanguageChange = vi.fn();
    const speechService: SpeechService = {
      isSupported: () => true,
      speak: vi.fn((text, rate, lang) => ({ text, rate: rate === 'slow' ? 0.75 : 1, lang })),
      stop: vi.fn(),
    };

    const view = render(
      <SpeechProvider enabled rate="normal" language="en-GB" service={speechService}>
        <MePage
          course={basicEnglishCourse}
          repository={createMockRepository()}
          readingEnabled
          onReadingEnabledChange={vi.fn()}
          speechRate="normal"
          onSpeechRateChange={vi.fn()}
          speechLanguage="en-GB"
          onSpeechLanguageChange={onSpeechLanguageChange}
          themePreference="system"
          onThemePreferenceChange={onThemePreferenceChange}
        />
      </SpeechProvider>,
    );

    // Only the 2 real neural voice packs are shown
    expect(screen.getByRole('radio', { name: 'American English' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'British English' })).toBeChecked();
    expect(screen.queryByRole('radio', { name: 'Australian English' })).not.toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'Canadian English' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Preview voice' }));
    expect(speechService.speak).toHaveBeenCalledWith(
      'My name is Anna. I am from China. I am a student.',
      'normal',
      'en-GB',
    );

    // View switch: Settings hides Progress blocks; Progress hides Settings
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    expect(screen.queryByRole('heading', { name: 'My Expressions' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Settings' })).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: 'Dark' }));
    expect(onThemePreferenceChange).toHaveBeenCalledWith('dark');

    await user.click(screen.getByRole('button', { name: 'Progress' }));
    expect(screen.getByRole('heading', { name: 'My Expressions' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Settings' })).not.toBeInTheDocument();

    // Disabling reading aloud hides live voice preview while keeping preferences editable with clear hints
    view.rerender(
      <SpeechProvider enabled={false} rate="normal" language="en-GB" service={speechService}>
        <MePage
          course={basicEnglishCourse}
          repository={createMockRepository()}
          readingEnabled={false}
          onReadingEnabledChange={vi.fn()}
          speechRate="normal"
          onSpeechRateChange={vi.fn()}
          speechLanguage="en-GB"
          onSpeechLanguageChange={onSpeechLanguageChange}
        />
      </SpeechProvider>,
    );
    await user.click(screen.getByRole('button', { name: 'All' }));
    expect(screen.getByText('Voice options · British English · Normal')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Preview voice' })).not.toBeInTheDocument();
    await user.click(screen.getByText('Voice options · British English · Normal'));
    expect(screen.getAllByText('Saved for when reading aloud is enabled.')).toHaveLength(2);
    expect(screen.getByRole('link', { name: 'GitHub Repository' })).toHaveAttribute(
      'href',
      'https://github.com/AndsGo/basic_english',
    );
    expect(screen.getByRole('link', { name: 'Report feedback' })).toHaveAttribute(
      'href',
      'https://github.com/AndsGo/basic_english/issues/new/choose',
    );
  });
});
