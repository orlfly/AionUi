import { config } from "dotenv-mono";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import {
  accountTableRelations,
  agentTableRelations,
  activityTableRelations,
  apikeyTableRelations,
  assetTableRelations,
  chatMessageTableRelations,
  columnTableRelations,
  commentTableRelations,
  customFieldDefinitionTableRelations,
  customFieldValueTableRelations,
  externalLinkTableRelations,
  githubIntegrationTableRelations,
  integrationTableRelations,
  labelTableRelations,
  notificationTableRelations,
  projectTableRelations,
  sessionTableRelations,
  taskRelationTableRelations,
  taskReminderSentTableRelations,
  taskTableRelations,
  teamAgentTableRelations,
  teamInvitationTableRelations,
  teamTableRelations,
  timeEntryTableRelations,
  userNotificationPreferenceTableRelations,
  userNotificationTeamProjectTableRelations,
  userNotificationTeamRuleTableRelations,
  userTableRelations,
  verificationTableRelations,
  workflowRuleTableRelations,
} from "./relations";
import { resolveDatabaseConnectionString } from "./resolve-database-url";
import {
  accountTable,
  agentTable,
  activityTable,
  apikeyTable,
  assetTable,
  chatConfigTable,
  chatMessageTable,
  columnTable,
  commentTable,
  customFieldDefinitionTable,
  customFieldValueTable,
  deviceCodeTable,
  externalLinkTable,
  githubImportTable,
  githubIntegrationTable,
  integrationTable,
  jobLeaseTable,
  labelTable,
  mcpOauthStateTable,
  notificationTable,
  projectTable,
  sessionTable,
  taskRelationTable,
  taskReminderSentTable,
  taskTable,
  teamAgentTable,
  teamInvitationTable,
  teamTable,
  timeEntryTable,
  userAvatarTable,
  userNotificationPreferenceTable,
  userNotificationTeamProjectTable,
  userNotificationTeamRuleTable,
  userTable,
  verificationTable,
  workflowRuleTable,
} from "./schema";

config();

export const schema = {
  accountTable,
  agentTable,
  assetTable,
  activityTable,
  apikeyTable,
  columnTable,
  commentTable,
  chatConfigTable,
  chatMessageTable,
  deviceCodeTable,
  externalLinkTable,
  githubImportTable,
  githubIntegrationTable,

  integrationTable,

  jobLeaseTable,
  labelTable,
  mcpOauthStateTable,
  notificationTable,
  projectTable,
  sessionTable,
  taskRelationTable,
  taskReminderSentTable,
  taskTable,
  teamAgentTable,
  teamInvitationTable,
  teamTable,
  timeEntryTable,
  userTable,
  userAvatarTable,
  userNotificationPreferenceTable,
  userNotificationTeamProjectTable,
  userNotificationTeamRuleTable,
  verificationTable,
  workflowRuleTable,
  accountTableRelations,
  assetTableRelations,
  activityTableRelations,
  apikeyTableRelations,
  columnTableRelations,
  commentTableRelations,
  chatMessageTableRelations,
  externalLinkTableRelations,
  githubIntegrationTableRelations,
  integrationTableRelations,
  labelTableRelations,
  notificationTableRelations,
  projectTableRelations,
  sessionTableRelations,
  taskRelationTableRelations,
  taskReminderSentTableRelations,
  taskTableRelations,
  teamAgentTableRelations,
  teamInvitationTableRelations,
  teamTableRelations,
  timeEntryTableRelations,
  userTableRelations,
  userNotificationPreferenceTableRelations,
  userNotificationTeamProjectTableRelations,
  userNotificationTeamRuleTableRelations,
  verificationTableRelations,
  workflowRuleTableRelations,
  customFieldDefinitionTable,
  customFieldValueTable,
  customFieldDefinitionTableRelations,
  customFieldValueTableRelations,
};

type DatabaseInstance = ReturnType<typeof drizzle<typeof schema>>;

let pool: Pool | undefined;
let dbInstance: DatabaseInstance | undefined;

export function getDatabasePool(): Pool {
  if (!pool) {
    pool = new Pool({
      connectionString: resolveDatabaseConnectionString(),
      // Fail fast when Railway's internal network is slow rather than hanging
      // indefinitely and blocking every API request.
      connectionTimeoutMillis: 5_000,
      idleTimeoutMillis: 30_000,
      max: 10,
    });
  }

  return pool;
}

export function getDatabase(): DatabaseInstance {
  if (!dbInstance) {
    dbInstance = drizzle(getDatabasePool(), {
      schema,
    });
  }

  return dbInstance;
}

const db = new Proxy({} as DatabaseInstance, {
  get(_target, property, receiver) {
    const value = Reflect.get(getDatabase(), property, receiver);

    if (typeof value === "function") {
      return value.bind(getDatabase());
    }

    return value;
  },
});

export default db;
