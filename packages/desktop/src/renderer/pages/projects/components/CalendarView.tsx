/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import { Button, Empty, Radio, Tooltip } from '@arco-design/web-react';
import { Left, Plus, Right } from '@icon-park/react';
import { useTranslation } from 'react-i18next';
import type { KaneoBoard, KaneoTask } from '@/common/types/kaneoProjects';
import { addDays, isToday, startOfDay, startOfMonth } from '../utils/dates';
import { priorityColor, taskDisplayKey } from '../utils/tasks';
import { dayKey, groupTasksByDay } from '../utils/filters';

type CalendarViewProps = {
  board: KaneoBoard;
  onOpenTask: (taskId: string) => void;
  onCreateTask: (date: Date) => void;
};

type CalendarMode = 'month' | 'week';

const DAYS_IN_GRID = 42;

const CalendarView: React.FC<CalendarViewProps> = ({ board, onOpenTask, onCreateTask }) => {
  const { t, i18n } = useTranslation();
  const [mode, setMode] = useState<CalendarMode>(() => {
    if (typeof localStorage === 'undefined') return 'month';
    return localStorage.getItem('kaneo.projects.calendarMode') === 'week' ? 'week' : 'month';
  });
  const [cursor, setCursor] = useState(() => startOfMonth(new Date()));

  const changeMode = (next: CalendarMode) => {
    setMode(next);
    try {
      localStorage.setItem('kaneo.projects.calendarMode', next);
    } catch {
      // Persisting the mode is optional.
    }
  };

  const tasksByDay = useMemo(() => groupTasksByDay(board.columns.flatMap((column) => column.tasks)), [board.columns]);

  const gridStart = useMemo(() => {
    if (mode === 'week') {
      const day = startOfDay(cursor);
      return addDays(day, -day.getDay());
    }
    const monthStart = startOfMonth(cursor);
    return addDays(monthStart, -monthStart.getDay());
  }, [cursor, mode]);

  const cells = useMemo(
    () => Array.from({ length: mode === 'week' ? 7 : DAYS_IN_GRID }, (_, index) => addDays(gridStart, index)),
    [gridStart, mode]
  );

  const weekdays = useMemo(() => {
    const base = new Date(2024, 0, 7); // Sunday
    return Array.from({ length: 7 }, (_, index) =>
      new Intl.DateTimeFormat(i18n.language, { weekday: 'short' }).format(addDays(base, index))
    );
  }, [i18n.language]);

  const title =
    mode === 'week'
      ? `${new Intl.DateTimeFormat(i18n.language, { month: 'short', day: 'numeric' }).format(cells[0])} – ${new Intl.DateTimeFormat(
          i18n.language,
          { month: 'short', day: 'numeric', year: 'numeric' }
        ).format(cells[6])}`
      : new Intl.DateTimeFormat(i18n.language, { month: 'long', year: 'numeric' }).format(cursor);

  const step = (direction: -1 | 1) => {
    if (mode === 'week') {
      setCursor(addDays(startOfDay(cursor), direction * 7));
      return;
    }
    setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + direction, 1));
  };

  return (
    <div className='flex h-full min-h-0 flex-col px-20px py-16px md:px-32px'>
      <div className='mb-12px flex flex-wrap items-center gap-8px'>
        <Button
          size='small'
          icon={<Left size={14} />}
          aria-label={mode === 'week' ? t('projects.calendar.previousWeek') : t('projects.calendar.previous')}
          onClick={() => step(-1)}
        />
        <div className='min-w-180px text-center text-14px font-medium text-t-primary'>{title}</div>
        <Button
          size='small'
          icon={<Right size={14} />}
          aria-label={mode === 'week' ? t('projects.calendar.nextWeek') : t('projects.calendar.next')}
          onClick={() => step(1)}
        />
        <Button size='small' onClick={() => setCursor(new Date())}>
          {t('projects.calendar.today')}
        </Button>
        <div className='flex-1' />
        <Radio.Group type='button' size='small' value={mode} onChange={(value) => changeMode(value as CalendarMode)}>
          <Radio value='month'>{t('projects.calendar.month')}</Radio>
          <Radio value='week'>{t('projects.calendar.week')}</Radio>
        </Radio.Group>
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
          const tasks = tasksByDay.get(dayKey(date)) ?? [];
          const inMonth = mode === 'week' || date.getMonth() === cursor.getMonth();
          return (
            <div
              key={dayKey(date)}
              className={`group relative min-h-96px border-r border-b border-solid border-[var(--color-border-2)] p-6px ${
                inMonth ? 'bg-[var(--color-bg-2)]' : 'bg-[var(--color-fill-1)] opacity-60'
              }`}
            >
              <div className='mb-4px flex items-center'>
                <div
                  className={`flex h-20px w-20px items-center justify-center rounded-full text-11px ${
                    isToday(date) ? 'bg-[rgb(var(--primary-6))] text-white' : 'text-t-secondary'
                  }`}
                >
                  {date.getDate()}
                </div>
                <div className='flex-1' />
                <Tooltip content={t('projects.board.addTask')}>
                  <Button
                    type='text'
                    size='mini'
                    icon={<Plus size={12} />}
                    aria-label={t('projects.board.addTask')}
                    className='opacity-0 group-hover:opacity-100'
                    onClick={() => onCreateTask(date)}
                  />
                </Tooltip>
              </div>
              <div className='space-y-3px'>
                {tasks.slice(0, 3).map((task: KaneoTask) => (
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
