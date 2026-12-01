/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo } from 'react';
import { Empty } from '@arco-design/web-react';
import { useTranslation } from 'react-i18next';
import type { KaneoBoard } from '@/common/types/kaneoProjects';
import { addDays } from '../utils/dates';
import { priorityColor, taskDisplayKey } from '../utils/tasks';
import { buildTimelineRows, computeTimelineRange, timelinePlacement } from '../utils/timeline';
import { usePersistentScroll } from '../hooks/usePersistentScroll';

type TimelineViewProps = {
  board: KaneoBoard;
  onOpenTask: (taskId: string) => void;
};

const TimelineView: React.FC<TimelineViewProps> = ({ board, onOpenTask }) => {
  const { t, i18n } = useTranslation();
  const scrollRef = usePersistentScroll(board.project.id, 'timeline');
  const tasks = useMemo(() => board.columns.flatMap((column) => column.tasks), [board.columns]);

  const dated = useMemo(() => buildTimelineRows(tasks), [tasks]);
  const { rangeStart, rangeEnd, days } = useMemo(() => computeTimelineRange(dated), [dated]);

  if (!dated.length) {
    return (
      <div className='flex h-full items-center justify-center'>
        <Empty description={t('projects.timeline.empty')} />
      </div>
    );
  }

  const dayTicks = Array.from({ length: days }, (_, index) => addDays(rangeStart, index));

  return (
    <div className='flex h-full min-h-0 flex-col px-20px py-16px md:px-32px'>
      <div className='mb-10px flex text-11px text-t-tertiary'>
        <div className='w-260px shrink-0'>{t('projects.timeline.task')}</div>
        <div className='relative flex-1'>
          <div className='flex justify-between'>
            <span>{new Intl.DateTimeFormat(i18n.language, { month: 'short', day: 'numeric' }).format(rangeStart)}</span>
            <span>{new Intl.DateTimeFormat(i18n.language, { month: 'short', day: 'numeric' }).format(rangeEnd)}</span>
          </div>
        </div>
      </div>
      <div ref={scrollRef} className='min-h-0 flex-1 overflow-auto'>
        <div className='min-w-700px'>
          <div className='mb-2px flex'>
            <div className='w-260px shrink-0' />
            <div className='relative flex-1 border-b border-solid border-[var(--color-border-2)]'>
              <div className='flex h-20px'>
                {dayTicks.map((day, index) => (
                  <div
                    key={day.toISOString()}
                    className='flex-1 border-r border-solid border-[var(--color-border-2)] text-center text-9px text-t-tertiary'
                    title={day.toDateString()}
                  >
                    {index % 7 === 0 ? day.getDate() : ''}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {dated.map(({ task, start, end }) => {
            const { offset, span } = timelinePlacement({ task, start, end }, rangeStart, days);
            return (
              <div
                key={task.id}
                className='flex items-center border-b border-solid border-[var(--color-border-2)] py-6px'
              >
                <button
                  type='button'
                  className='w-260px shrink-0 truncate border-0 bg-transparent p-0 text-left text-12px text-t-primary hover:text-[rgb(var(--primary-6))]'
                  onClick={() => onOpenTask(task.id)}
                >
                  <span className='mr-6px text-10px text-t-tertiary'>{taskDisplayKey(task, board.project.slug)}</span>
                  {task.title}
                </button>
                <div className='relative h-22px flex-1'>
                  <div
                    className='absolute top-3px h-16px rounded-6px px-6px text-10px leading-16px text-white'
                    style={{
                      left: `${(offset / days) * 100}%`,
                      width: `${(span / days) * 100}%`,
                      minWidth: 20,
                      backgroundColor: priorityColor(task.priority),
                    }}
                    title={task.title}
                    onClick={() => onOpenTask(task.id)}
                  >
                    <span className='truncate'>{task.title}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default TimelineView;
