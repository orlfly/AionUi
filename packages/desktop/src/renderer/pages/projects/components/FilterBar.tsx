/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Button, Input, Select, Tag } from '@arco-design/web-react';
import { Close, Sort } from '@icon-park/react';
import { useTranslation } from 'react-i18next';
import type {
  KaneoBoard,
  KaneoLabel,
  KaneoMember,
  KaneoPriority,
  KaneoSortBy,
  KaneoTaskFilters,
} from '@/common/types/kaneoProjects';
import { PRIORITIES, priorityColor, priorityTranslationKey } from '../utils/tasks';
import { activeFilterCount } from '../utils/filters';

type FilterBarProps = {
  filters: KaneoTaskFilters;
  columns: KaneoBoard['columns'];
  members: KaneoMember[];
  labels: KaneoLabel[];
  onChange: (filters: KaneoTaskFilters) => void;
  onClear: () => void;
};

const SORT_OPTIONS: { value: KaneoSortBy; labelKey: string }[] = [
  { value: 'position', labelKey: 'projects.list.sortPosition' },
  { value: 'createdAt', labelKey: 'projects.list.sortCreated' },
  { value: 'priority', labelKey: 'projects.list.sortPriority' },
  { value: 'dueDate', labelKey: 'projects.list.sortDue' },
  { value: 'title', labelKey: 'projects.list.sortTitle' },
  { value: 'number', labelKey: 'projects.list.sortNumber' },
];

const FilterBar: React.FC<FilterBarProps> = ({ filters, columns, members, labels, onChange, onClear }) => {
  const { t } = useTranslation();
  const activeCount = activeFilterCount(filters);
  const update = (patch: Partial<KaneoTaskFilters>) => onChange({ ...filters, ...patch });

  return (
    <div className='flex flex-wrap items-center gap-8px border-b border-solid border-[var(--color-border-2)] px-20px py-8px md:px-32px'>
      <Input.Search
        size='small'
        allowClear
        value={filters.search}
        onChange={(value) => update({ search: value })}
        placeholder={t('projects.filters.search')}
        className='w-200px'
      />
      <Select
        size='small'
        allowClear
        value={filters.status || undefined}
        onChange={(value) => update({ status: value ?? '' })}
        placeholder={t('projects.filters.status')}
        className='w-130px'
      >
        {columns.map((column) => (
          <Select.Option key={column.slug} value={column.slug}>
            {column.name}
          </Select.Option>
        ))}
      </Select>
      <Select
        size='small'
        allowClear
        value={filters.priority || undefined}
        onChange={(value) => update({ priority: value ?? '' })}
        placeholder={t('projects.filters.priority')}
        className='w-130px'
      >
        {PRIORITIES.map((priority: KaneoPriority) => (
          <Select.Option key={priority} value={priority}>
            <span className='inline-flex items-center gap-5px'>
              <span className='h-6px w-6px rounded-full' style={{ backgroundColor: priorityColor(priority) }} />
              {t(priorityTranslationKey(priority))}
            </span>
          </Select.Option>
        ))}
      </Select>
      <Select
        size='small'
        allowClear
        value={filters.assigneeId || undefined}
        onChange={(value) => update({ assigneeId: value ?? '' })}
        placeholder={t('projects.filters.assignee')}
        className='w-150px'
      >
        {members.map((member) => (
          <Select.Option key={member.id} value={member.id}>
            {member.name}
          </Select.Option>
        ))}
      </Select>
      <Select
        size='small'
        allowClear
        value={filters.labelId || undefined}
        onChange={(value) => update({ labelId: value ?? '' })}
        placeholder={t('projects.filters.label')}
        className='w-130px'
      >
        {labels
          .filter((label) => !label.taskId)
          .map((label) => (
            <Select.Option key={label.id} value={label.id}>
              <span className='inline-flex items-center gap-5px'>
                <span className='h-6px w-6px rounded-full' style={{ backgroundColor: label.color }} />
                {label.name}
              </span>
            </Select.Option>
          ))}
      </Select>
      <Select
        size='small'
        value={filters.due}
        onChange={(value) => update({ due: value as KaneoTaskFilters['due'] })}
        className='w-130px'
      >
        <Select.Option value='any'>{t('projects.filters.dueAny')}</Select.Option>
        <Select.Option value='overdue'>{t('projects.filters.dueOverdue')}</Select.Option>
        <Select.Option value='week'>{t('projects.filters.dueWeek')}</Select.Option>
        <Select.Option value='month'>{t('projects.filters.dueMonth')}</Select.Option>
      </Select>
      <div className='flex-1' />
      <Select
        size='small'
        value={filters.sortBy}
        onChange={(value) => update({ sortBy: value as KaneoSortBy })}
        className='w-140px'
        prefix={<Sort size={13} />}
      >
        {SORT_OPTIONS.map((option) => (
          <Select.Option key={option.value} value={option.value}>
            {t(option.labelKey)}
          </Select.Option>
        ))}
      </Select>
      <Button
        size='small'
        type='text'
        aria-label={filters.sortOrder === 'asc' ? t('projects.filters.sortDesc') : t('projects.filters.sortAsc')}
        onClick={() => update({ sortOrder: filters.sortOrder === 'asc' ? 'desc' : 'asc' })}
      >
        {filters.sortOrder === 'asc' ? t('projects.filters.sortAsc') : t('projects.filters.sortDesc')}
      </Button>
      {activeCount > 0 && (
        <>
          <Tag size='small' color='arcoblue'>
            {t('projects.filters.active', { count: activeCount })}
          </Tag>
          <Button size='small' type='text' icon={<Close size={13} />} onClick={onClear}>
            {t('projects.filters.clear')}
          </Button>
        </>
      )}
    </div>
  );
};

export default FilterBar;
