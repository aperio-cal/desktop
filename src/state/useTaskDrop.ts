import { useCallback, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import type { FamilyTarget, Task } from '@aperio/shared';

import { onTheirWay } from './onTheirWay';
import { useQuestions } from './useQuestions';
import { useTaskActions, useTellTask } from './useTaskActions';
import { useTellOutcome } from './useTellOutcome';

const goes = onTheirWay<Task, FamilyTarget>(
  (task) => task,
  (at, target) =>
    at.list_id === target.list_id &&
    // A drop on a list names no place inside it.
    (target.section_id == null || at.section_id === target.section_id),
);

/** What a drop of a task on a list or a section does. The caller renders `questionDialog`
 *  once. */
export function useTaskDrop(): {
  drop: (task: Task, target: FamilyTarget) => void;
  questionDialog: ReactNode;
} {
  const { t } = useTranslation();
  const tellOutcome = useTellOutcome();
  const { move } = useTaskActions();
  const tell = useTellTask();
  const { inTurn, questionDialog } = useQuestions();
  const drop = useCallback(
    (task: Task, target: FamilyTarget) => {
      // Two servers may each have a task 42.
      goes(JSON.stringify([task.list_id, task.id]), task, target, async (now) => {
        let there = now;
        await inTurn(
          async (asker) => {
            const told = await tell(move({ task: now, target }, asker));
            there = told?.task ?? now;
          },
          () => tellOutcome(t('actions.moveDropped', { title: task.title }), 'nothing'),
        );
        return there;
      });
    },
    [inTurn, move, t, tell, tellOutcome],
  );
  return { drop, questionDialog };
}
