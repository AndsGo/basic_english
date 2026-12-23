import { Button } from './ui/Button';
import type { ReactNode } from 'react';
import type { Day, SceneRemixTask } from '../domain/types';
import type { UserOutput } from '../storage/progressRepository';
import { SceneRemixCard, type SceneRemixSubmitResult } from './SceneRemixCard';
import { StudyCardAction } from './StudyCardAction';

const completedChecklistLabels: Record<keyof UserOutput['checklist'], string> = {
  usedTargetPattern: "Used today's pattern",
  usedLessonWords: 'Used lesson words',
  hasSubjects: 'Each sentence has a subject',
  meaningIsClear: 'Meaning is clear',
};

export function CompletionSummary({
  day,
  output,
  reviewCount,
  nextDay,
  onStartNextDay,
  remixTask,
  onSceneRemixSubmit,
  learningReport,
}: {
  day: Day;
  output: UserOutput;
  reviewCount: number;
  nextDay?: Day;
  onStartNextDay?: () => void;
  remixTask?: SceneRemixTask;
  onSceneRemixSubmit?: (task: SceneRemixTask, result: SceneRemixSubmitResult) => void | Promise<void>;
  learningReport?: ReactNode;
}) {
  const completedChecklist = Object.entries(output.checklist)
    .filter(([, isComplete]) => isComplete)
    .map(([key]) => completedChecklistLabels[key as keyof UserOutput['checklist']]);
  const hasSceneSummary = Boolean(output.scene?.sceneText.trim() || output.scene?.dialogue.trim());
  const shareableLines =
    output.scene && hasSceneSummary
      ? [output.scene.sceneText.trim(), output.scene.dialogue.trim()].filter(Boolean)
      : [output.text.trim()].filter(Boolean);

  return (
    <section className="completion-summary">
      <h3>Day {day.dayNumber} complete</h3>
      <p>You can now say: {day.goal}</p>
      <p>Practiced {day.wordIds.length} words and {day.patternIds.length} patterns.</p>
      <h4>Your output</h4>
      {output.scene && hasSceneSummary ? (
        <div className="saved-output">
          <p>
            <strong>Scene</strong>
          </p>
          <p>{output.scene.sceneText}</p>
          <p>
            <strong>Dialogue</strong>
          </p>
          <p>{output.scene.dialogue}</p>
        </div>
      ) : (
        <p className="saved-output">{output.text || 'No saved output text.'}</p>
      )}
      <p>Self rating: {output.selfRating}</p>
      {completedChecklist.length > 0 && (
        <ul className="completion-checklist">
          {completedChecklist.map((label) => (
            <li key={label}>{label}</li>
          ))}
        </ul>
      )}
      {shareableLines.length > 0 && (
        <div className="completion-share-row">
          <StudyCardAction
            eyebrow={`Day ${day.dayNumber} · ${day.title}`}
            title={`I can now say: ${day.goal}`}
            lines={shareableLines}
            fileSlug={day.id}
          />
        </div>
      )}
      <p>Review tomorrow: {reviewCount}</p>
      {learningReport}
      {remixTask && onSceneRemixSubmit && (
        <SceneRemixCard task={remixTask} onSubmit={(result) => onSceneRemixSubmit(remixTask, result)} />
      )}
      {nextDay ? (
        <Button variant="primary" type="button" onClick={onStartNextDay}>
          Start Day {nextDay.dayNumber}
        </Button>
      ) : (
        <p>View course result</p>
      )}
    </section>
  );
}
