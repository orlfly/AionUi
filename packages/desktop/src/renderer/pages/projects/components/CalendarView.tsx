/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import { Button, Empty } from '@arco-design/web-react';
import { Left, Right } from '@icon-park/react';
import { useTranslation } from 'react-i18next';
import type { KaneoBoard, KaneoTask } from '@/common/types/kaneoProjects';
import {
  addDays,
  isToday,
  parseKaneoDate,
  startOfMonth,
} from '../utils/dates';
import { priorityColor, taskDisplayKey } from '../utils/tasks';

type CalendarViewProps = {
  board: KaneoBoard;
  onOpenTask: (taskId: string) => void;
};

const CalendarView: React.FC<CalendarViewProps> = ({ board, onOpenTask }) => {
  const { t, i18n } = useTranslation();
  const [cursor, setCursor] = useState(() => startOfMonth(new Date()));

  const tasksByDay = useMemo(() => {
    const map = new Map<string, KaneoTask[]>();
    for (const column of board.columns) {
      for (const task of column.tasks) {
        if (!task.dueDate) continue;
        const date = parseKaneoDate(task.dueDate);
        if (!date) continue;
        const key = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
        const list = map.get(key) ?? [];
        list.push(task);
        map.set(key, list);
      }
    }
    return map;
  }, [board.columns]);

  const monthStart = startOfMonth(cursor);
  const gridStart = addDays(monthStart, -monthStart.getDay());
  const cells = useMemo(() => {
    const total = 42;
    return Array.from({ length: total }, (_, index) => addDays(gridStart, index));
  }, [gridStart]);

  const weekdays = useMemo(() => {
    const base = new Date(2024, 0, 7); // Sunday
    return Array.from({ length: 7 }, (_, index) =>
      new Intl.DateTimeFormat(i18n.language, { weekday: 'short' }).format(addDays(base, index))
    );
  }, [i18n.language]);

  return (
    <div className='flex h-full min-h-0 flex-col px-20px py-16px md:px-32px'>
      <div className='mb-12px flex items-center gap-8px'>
        <Button
          size='small'
          icon={<Left size={14} />}
          aria-label={t('projects.calendar.previous')}
          onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))}
        />
        <div className='min-w-180px text-center text-14px font-medium text-t-primary'>
          {new Intl.DateTimeFormat(i18n.language, { month: 'long', year: 'numeric' }).format(cursor)}
        </div>
        <Button
          size='small'
          icon={<Right size={14} />}
          aria-label={t('projects.calendar.next')}
          onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))}
        />
        <Button size='small' onClick={() => setCursor(startOfMonth(new Date()))}>
          {t('projects.calendar.today')}
        </Button>
      </div>

      <div className='grid grid-cols-7 border-l border-t border-solid border-[var(--color-border-2)]'>
        {weekdays.map((day) => (
          <div
            key={day}
            className='border-r border-b border-solid border-[var(--color-border-2)] bg-[var(--color-fill-1)] px-8px py-6px text-center text-11px font-medium text-t-secondary'
          >
            {day}
          </div>
        ))}
        {cells.map((date) => {
          const key = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
          const tasks = tasksByDay.get(key) ?? [];
          const inMonth = date.getMonth() === cursor.getMonth();
          return (
            <div
              key={key}
              className={`min-h-96px border-r border-b border-solid border-[var(--color-border-2)] p-6px ${
                inMonth ? 'bg-[var(--color-bg-2)]' : 'bg-[var(--color-fill-1)] opacity-60'
              }`}
            >
              <div
                className={`mb-4px flex h-20px w-20px items-center justify-center rounded-full text-11px ${
                  isToday(date) ? 'bg-[rgb(var(--primary-6))] text-white' : 'text-t-secondary'
                }`}
              >
                {date.getDate()}
              </div>
              <div className='space-y-3px'>
                {tasks.slice(0, 3).map((task) => (
                  <button
                    key={task.id}
                    type='button'
                    className='flex w-full items-center gap-4px truncate rounded-4px border-0 bg-[var(--color-fill-2)] px-4px py-2px text-left text-10px leading-14px text-t-primary hover:bg-[var(--color-fill-3)]'
                    onClick={() => onOpenTask(task.id)}
                    title={`${taskDisplayKey(task, board.project.slug)} ${task.title}`}
                  >
                    <span
                      className='h-5px w-5px shrink-0 rounded-full'
                      style={{ backgroundColor: priorityColor(task.priority) }}
                    />
                    <span className='truncate'>{task.title}</span>
                  </button>
                ))}
                {tasks.length > 3 && (
                  <div className='text-10px text-t-tertiary'>
                    {t('projects.calendar.more', { count: tasks.length - 3 })}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {!board.columns.some((column) => column.tasks.some((task) => task.dueDate)) && (
        <div className='mt-24px'>
          <Empty description={t('projects.calendar.empty')} />
        </div>
      )}
    </div>
  );
};

export default CalendarView;
