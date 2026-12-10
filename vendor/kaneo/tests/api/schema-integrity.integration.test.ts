/**
 * Schema integrity for the board collaboration migration.
 *
 * Runs only when `KANEO_TEST_DATABASE_URL` points at a Kaneo database that has
 * the migrations applied (the disposable bundled Postgres used by the other
 * integration suites). The tests read the catalog directly because the
 * assertions are about the migration itself: backfilled project ids, the
 * `on delete set null` rule, the duplicate-merge unique index, and the claim
 * lease index.
 */

import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { Client } from 'pg';

const connectionString = process.env.KANEO_TEST_DATABASE_URL;
const enabled = Boolean(connectionString);

type Column = {
  column_name: string;
  is_nullable: string;
  data_type: string;
};

describe.skipIf(!enabled)('board collaboration schema', () => {
  let client: Client;

  beforeAll(async () => {
    client = new Client({ connectionString });
    await client.connect();
  });

  afterAll(async () => {
    await client.end();
  });

  async function columns(table: string): Promise<Map<string, Column>> {
    const { rows } = await client.query<Column>(
      `select column_name, is_nullable, data_type
         from information_schema.columns
        where table_schema = 'public' and table_name = $1`,
      [table]
    );
    return new Map(rows.map((row) => [row.column_name, row]));
  }

  it('adds the record attribution columns and makes task_id nullable', async () => {
    const activity = await columns('activity');
    for (const column of ['project_id', 'actor_role', 'actor_agent_id', 'source']) {
      expect(activity.has(column), `activity.${column}`).toBe(true);
    }
    expect(activity.get('task_id')?.is_nullable).toBe('YES');
  });

  it('cascades a task delete to a null record task while keeping the project', async () => {
    const { rows } = await client.query<{ delete_rule: string; column_name: string }>(
      `select rc.delete_rule, kcu.column_name
         from information_schema.referential_constraints rc
         join information_schema.key_column_usage kcu
           on kcu.constraint_name = rc.constraint_name
          and kcu.constraint_schema = rc.constraint_schema
          and kcu.table_name = 'activity'
        where rc.constraint_schema = 'public'
          and kcu.column_name in ('task_id', 'project_id')`
    );
    const taskRule = rows.find((row) => row.column_name === 'task_id');
    expect(taskRule?.delete_rule).toBe('SET NULL');
    const projectRule = rows.find((row) => row.column_name === 'project_id');
    expect(projectRule?.delete_rule).not.toBe('SET NULL');
  });

  it('backfills project_id for every record that still has a task', async () => {
    const { rows } = await client.query<{ missing: string }>(
      `select count(*)::text as missing
         from activity a
         join task t on t.id = a.task_id
        where a.project_id is null`
    );
    expect(rows[0]?.missing).toBe('0');
  });

  it('keeps one attribution row per agent owner and local assistant', async () => {
    const { rows } = await client.query<{ indexdef: string }>(
      `select indexdef from pg_indexes
        where schemaname = 'public' and tablename = 'agent'`
    );
    const unique = rows.find(
      (row) =>
        row.indexdef.includes('UNIQUE') &&
        row.indexdef.includes('owner_user_id') &&
        row.indexdef.includes('local_assistant_id')
    );
    expect(unique, rows.map((row) => row.indexdef).join('\n')).toBeTruthy();

    // The migration merged duplicates before creating the index, so it can be
    // created again without a conflict. Re-running the same statement proves it
    // is idempotent.
    await client.query('create unique index if not exists agent_owner_local_assistant_idx_tmp on agent (owner_user_id, local_assistant_id)');
    await client.query('drop index if exists agent_owner_local_assistant_idx_tmp');
  });

  it('indexes the claim lease and the record feeds', async () => {
    const { rows } = await client.query<{ indexname: string }>(
      `select indexname from pg_indexes
        where schemaname = 'public' and tablename in ('task', 'activity')`
    );
    const names = rows.map((row) => row.indexname).join(' ');
    expect(names).toContain('claim_expires');
    expect(names).toMatch(/activity.*project/);
    expect(names).toMatch(/activity.*task/);
  });
});
