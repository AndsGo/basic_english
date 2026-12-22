import { useRef } from 'react';
import { Button } from './ui/Button';
import type { Course } from '../domain/types';
import { deriveCourseDayStates, getCurrentDayId, type CourseDayState } from '../domain/progress';

const dayStateLabels: Record<CourseDayState, string> = {
  completed: 'Completed',
  current: 'Current',
  locked: 'Locked',
  review_needed: 'Review needed',
};

export function CoursePage({
  course,
  completedDayIds,
  activeReviewDayIds,
  reviewCount,
  onStartDay,
}: {
  course: Course;
  completedDayIds: string[];
  activeReviewDayIds: string[];
  reviewCount: number;
  onStartDay: (dayId: string) => void;
}) {
  const allDays = course.weeks.flatMap((week) => week.days);
  const orderedDayIds = allDays.map((day) => day.id);
  const dayStates = deriveCourseDayStates({
    orderedDayIds,
    completedDayIds,
    activeReviewDayIds,
  });
  const completedDays = new Set(completedDayIds);
  const weekRefs = useRef<Record<string, HTMLDetailsElement | null>>({});
  const isCourseCompleted = allDays.length > 0 && allDays.every((day) => completedDays.has(day.id));
  const activeDayId = isCourseCompleted ? undefined : getCurrentDayId(completedDayIds, orderedDayIds);
  const currentDay = activeDayId ? allDays.find((day) => day.id === activeDayId) : undefined;
  const currentWeek = currentDay ? course.weeks.find((week) => week.id === currentDay.weekId) : undefined;

  const jumpToCurrentWeek = () => {
    if (!currentWeek) return;
    const details = weekRefs.current[currentWeek.id];
    if (!details) return;
    details.open = true;
    if (typeof details.scrollIntoView === 'function') {
      details.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
  };

  return (
    <section className="panel course-page">
      <p className="eyebrow">Your learning path</p>
      <h2>A year of everyday English</h2>
      <div className="course-overview-bar">
        <div>
          <p className="muted">Course progress: {completedDayIds.length} / {allDays.length} days</p>
          <p>
            Review: {reviewCount} {reviewCount === 1 ? 'item' : 'items'}
          </p>
        </div>
        {currentDay && currentWeek && (
          <div className="course-quick-actions">
            <Button variant="primary" type="button" onClick={() => onStartDay(currentDay.id)}>
              Continue Day {currentDay.dayNumber}
            </Button>
            {course.weeks.length > 1 && (
              <Button variant="secondary" type="button" onClick={jumpToCurrentWeek}>
                Jump to Week {currentWeek.number}
              </Button>
            )}
          </div>
        )}
      </div>
      {course.weeks.map((week, weekIndex) => {
        const previousWeeks = course.weeks.slice(0, weekIndex);
        const isWeekLocked = previousWeeks.some((previousWeek) =>
          previousWeek.days.some((day) => !completedDays.has(day.id)),
        );
        const completedWeekDayCount = week.days.filter((day) => completedDays.has(day.id)).length;
        const lockedMessage = isWeekLocked ? `Complete Week ${week.number - 1} to unlock ${week.title}.` : undefined;

        return (
          <details
            ref={(node) => {
              weekRefs.current[week.id] = node;
            }}
            className="week-section"
            key={week.id}
            open={week.id === currentWeek?.id || (isCourseCompleted && weekIndex === course.weeks.length - 1)}
          >
            <summary>
            <h2>
              Week {week.number}: {week.title}
            </h2>
            <p>{week.goal}</p>
            <p>
              {completedWeekDayCount} / {week.days.length} days completed
            </p>
            </summary>
            <div className="day-list">
              {week.days.map((day) => {
                const state = isWeekLocked ? 'locked' : dayStates[day.id];
                const actionLabel =
                  state === 'current' ? 'Open Today' : state === 'review_needed' ? 'Review Day' : undefined;

                return (
                  <article className={`day-row day-row--${state}`} key={day.id}>
                    <div className="button-row">
                      <strong>
                        Day {day.dayNumber}: {day.title}
                      </strong>
                      <span className="status-pill">{dayStateLabels[state]}</span>
                    </div>
                    <span>{day.goal}</span>
                    <small>{day.estimatedMinutes} minutes</small>
                    {lockedMessage && <small className="helper-text">{lockedMessage}</small>}
                {state === 'current' && actionLabel && (
                  <Button variant="secondary" type="button" onClick={() => onStartDay(day.id)}>
                    {actionLabel}
                  </Button>
                    )}
                  </article>
                );
              })}
            </div>
          </details>
        );
      })}
    </section>
  );
}
