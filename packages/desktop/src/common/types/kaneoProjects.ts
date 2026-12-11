/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/** Lifecycle status of the current user's Kaneo link. */
export type KaneoLinkState = 'unlinked' | 'linked' | 'needs_reauth' | 'error';

/** Link + service status returned by `GET /api/kaneo/status`. */
export type KaneoLinkStatus = {
  baseUrl: string;
  status: KaneoLinkState;
  username: string | null;
  email: string | null;
  teamId: string | null;
  warning: string | null;
  lastError: string | null;
  reachable: boolean;
};

/** A Kaneo team the linked user belongs to. */
export type KaneoTeam = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  role: string | null;
  memberCount: number | null;
  projectCount: number | null;
  ownerUserId: string | null;
  createdAt: string | null;
  archivedAt: string | null;
  isDefault: boolean;
};

/** An assistant identity on a Kaneo team roster. */
export type KaneoTeamAgent = {
  id: string;
  name: string;
  ownerUserId: string;
  ownerName: string;
  joinedAt: string;
  isMine: boolean;
  /** Only populated for the caller's own assistants. */
  localAssistantId: string | null;
  /** Kaneo execution role used for gate routing and coverage. */
  role: string | null;
};

export type KaneoTeamInvitationStatus = 'pending' | 'accepted' | 'rejected' | 'cancelled' | 'expired';

/** A team invitation, either sent by a team owner or received by the caller. */
export type KaneoTeamInvitation = {
  id: string;
  teamId: string;
  teamName: string;
  inviterUserId: string;
  inviterName: string;
  inviteeUserId: string;
  inviteeEmail: string;
  status: KaneoTeamInvitationStatus;
  createdAt: string;
  expiresAt: string;
  respondedAt: string | null;
};

export type KaneoProjectStatistics = {
  completionPercentage: number;
  totalTasks: number;
  dueDate: string | null;
};

/** Normalized project row. */
export type KaneoProject = {
  id: string;
  teamId: string;
  slug: string;
  icon: string | null;
  name: string;
  description: string | null;
  createdAt: string | null;
  isPublic: boolean | null;
  archivedAt: string | null;
  position: number | null;
  lastTaskNumber: number | null;
  statistics?: KaneoProjectStatistics | null;
};

export type KaneoProjectList = {
  projects: KaneoProject[];
  defaultTeamId: string | null;
};

export type KaneoPriority = 'no-priority' | 'low' | 'medium' | 'high' | 'urgent';

/** Execution roles used by Kaneo claim routing and delivery gates. */
export const KANEO_AGENT_ROLES = [
  'coding',
  'product-design',
  'architecture-design',
  'devops',
  'ui-design',
  'testing',
  'code-review',
] as const;

export type KaneoAgentRole = (typeof KANEO_AGENT_ROLES)[number];

/** Board task shape returned by Kaneo. */
export type KaneoTask = {
  id: string;
  projectId: string;
  number: number | null;
  title: string;
  description: string | null;
  descriptionDeferred?: boolean;
  status: string;
  priority: KaneoPriority | string;
  position: number | null;
  userId: string | null;
  assigneeId: string | null;
  assigneeName: string | null;
  assigneeImage: string | null;
  startDate: string | null;
  dueDate: string | null;
  createdAt: string | null;
  requiredRole?: string | null;
  submittedRole?: string | null;
  /** A claim lease elapsed while the task still needs work. */
  stalled?: boolean;
  /** No agent on the project's roster can advance the stage it sits in. */
  handoffRequired?: boolean;
  labels?: KaneoLabel[];
  externalLinks?: unknown[];
};

export type KaneoTaskDetail = KaneoTask & {
  pausedReason?: string | null;
  customFields?: { fieldId: string; value: string }[];
};

export type KaneoColumn = {
  id: string;
  slug: string;
  name: string;
  icon: string | null;
  isFinal: boolean;
  position?: number;
  tasks: KaneoTask[];
};

export type KaneoBoardProject = {
  id: string;
  name: string;
  slug: string;
  icon: string | null;
  description: string | null;
  isPublic: boolean | null;
  teamId: string;
};

export type KaneoBoardPagination = {
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  relatedPage?: number;
  relatedPageSize?: number;
  relatedTotalPages?: number;
};

export type KaneoBoard = {
  project: KaneoBoardProject;
  columns: KaneoColumn[];
  archivedTasks: KaneoTask[];
  plannedTasks: KaneoTask[];
  pagination: KaneoBoardPagination;
};

export type KaneoLabel = {
  id: string;
  name: string;
  color: string;
  teamId?: string | null;
  taskId?: string | null;
};

export type KaneoComment = {
  id: string;
  taskId?: string;
  content: string;
  createdAt: string;
  userId?: string | null;
  authorName?: string | null;
  authorImage?: string | null;
  user?: { name: string; image: string | null } | null;
  /** Activity rows use `type`; comments are type `comment`. */
  type?: string;
};

export type KaneoActivity = {
  id: string;
  taskId: string;
  type: string;
  content: string | null;
  createdAt: string;
  userId: string | null;
  userName?: string | null;
  userImage?: string | null;
  metadata?: Record<string, unknown> | null;
  eventData?: unknown;
  externalUserName?: string | null;
};

export type KaneoMember = {
  id: string;
  name: string;
  email?: string | null;
  image?: string | null;
  role?: string;
  joinedAt?: string;
  ownerName?: string;
  isMine?: boolean;
  localAssistantId?: string | null;
};

export type KaneoNotification = {
  id: string;
  type: string;
  title: string;
  content?: string | null;
  taskId?: string | null;
  projectId?: string | null;
  isRead?: boolean;
  resourceId?: string | null;
  resourceType?: string | null;
  eventData?: { projectId?: string | null; taskId?: string | null } | null;
  read: boolean;
  createdAt: string;
};

export type KaneoTimeEntry = {
  id: string;
  taskId: string;
  startTime: string;
  endTime: string | null;
  duration: number | null;
  description: string | null;
  userId?: string | null;
  createdAt?: string;
};

export type KaneoSearchResult = {
  tasks?: KaneoTask[];
  projects?: KaneoProject[];
  teams?: KaneoTeam[];
  comments?: KaneoActivity[];
  activities?: KaneoActivity[];
};

/** One account row from the administrator-only Kaneo user API. */
export type KaneoAdminUser = {
  id: string;
  username: string | null;
  displayUsername: string | null;
  name: string;
  email: string;
  role: 'admin' | 'user';
  banned: boolean;
  createdAt: string | null;
};

export type KaneoAdminUserList = {
  users: KaneoAdminUser[];
};

export type KaneoAdminUserRef = {
  id: string;
  username: string | null;
};

export type KaneoAdminCreateUserInput = {
  username: string;
  name: string;
  email?: string;
  password: string;
  role: 'admin' | 'user';
};

export type KaneoAdminUpdateUserInput = {
  name?: string;
  role?: 'admin' | 'user';
  banned?: boolean;
};

/** Stable error codes shared with AionCore. */
export type KaneoErrorCode =
  | 'KANEO_LINK_REQUIRED'
  | 'KANEO_NEEDS_REAUTH'
  | 'KANEO_NOT_FOUND'
  | 'KANEO_INVALID'
  | 'KANEO_FORBIDDEN'
  | 'KANEO_CONFLICT'
  | 'KANEO_RATE_LIMITED'
  | 'KANEO_UNAVAILABLE'
  | 'KANEO_INCOMPATIBLE';

export type KaneoCreateProjectInput = {
  name: string;
  teamId?: string;
  icon?: string;
  slug?: string;
  description?: string;
};

export type KaneoUpdateProjectInput = {
  name?: string;
  icon?: string;
  slug?: string;
  description?: string;
  isPublic?: boolean;
};

export type KaneoCreateTaskInput = {
  title: string;
  description?: string;
  status?: string;
  priority?: string;
  startDate?: string | null;
  dueDate?: string | null;
  userId?: string | null;
};

export type KaneoUpdateTaskInput = {
  title?: string;
  description?: string;
  status?: string;
  priority?: string;
  startDate?: string | null;
  dueDate?: string | null;
  userId?: string | null;
  requiredRole?: string | null;
};

/** Operations accepted by Kaneo's single-request bulk task endpoint. */
export type KaneoBulkOperation =
  | 'updateStatus'
  | 'updatePriority'
  | 'updateAssignee'
  | 'delete'
  | 'addLabel'
  | 'removeLabel'
  | 'updateDueDate';

export type KaneoBulkTaskInput = {
  taskIds: string[];
  operation: KaneoBulkOperation;
  /** Unused by `delete`; `null` clears an assignee or due date. */
  value?: string | null;
};

export type KaneoDueFilter = 'any' | 'overdue' | 'week' | 'month';

export type KaneoSortBy = 'position' | 'createdAt' | 'priority' | 'dueDate' | 'title' | 'number';

/** Filters persisted per project and translated into board query parameters. */
export type KaneoTaskFilters = {
  search: string;
  status: string;
  priority: string;
  assigneeId: string;
  labelId: string;
  due: KaneoDueFilter;
  sortBy: KaneoSortBy;
  sortOrder: 'asc' | 'desc';
};

/** Kaneo identity resolved by AionCore from the stored login session. */
export type KaneoAgentIdentity = {
  user_id: string;
  username: string;
  email: string;
  base_url: string;
  kaneo_user_id: string;
};

/** Session-backed bootstrap for the assistant create flow. */
export type KaneoAgentBootstrap = {
  identity: KaneoAgentIdentity;
  teams: KaneoTeam[];
  baseUrl: string;
};

export type KaneoAgentRoleTemplate = {
  name: string;
  description: string;
};

export type KaneoAgentSkillTemplate = {
  name: string;
  description: string;
  forRoles: string[] | null;
};

/** Rich template shape returned by Kaneo's assistant-templates endpoint. */
export type KaneoAssistantTemplate = {
  id: string;
  source: 'kaneo';
  role: string;
  name: string;
  description: string;
  avatar: string;
  prompts: string[];
  skills: string[];
  content: string;
  sortOrder: number;
};

export type KaneoAgentTemplates = {
  roles: KaneoAgentRoleTemplate[];
  skills: KaneoAgentSkillTemplate[];
  agentRole?: string | null;
  templates?: KaneoAssistantTemplate[];
};

export type KaneoAgentConfigPackage = {
  roles: Record<string, string>;
  skills: Record<string, string>;
};

export type KaneoAgentSession = {
  token: string;
  expiresAt: number;
  refreshToken: string;
  refreshExpiresAt: number;
  projectId: string;
  agentRole: string;
  agentId?: string;
};

/** Windows the assignment-health projection accepts, mirroring the API. */
export type KaneoAssignmentHealthWindow = '1h' | '6h' | '24h' | '7d' | '30d';

export type KaneoAssignmentLatencyBucket = {
  key: string;
  maxSeconds: number | null;
  count: number;
  taskIds: string[];
};

export type KaneoAssignmentUnclaimedTask = {
  taskId: string;
  number: number | null;
  title: string;
  assigneeAgentId: string;
  requiredRole: string | null;
  waitingSeconds: number;
  stalled: boolean;
};

export type KaneoAssignmentGateRole = {
  role: string;
  stage: string;
  rosterAgents: number;
  covered: boolean;
  waitingTaskIds: string[];
};

/**
 * Assignment health for one project and window, computed on the server from the
 * board records alone. Every actionable number lists the task ids behind it.
 */
export type KaneoAssignmentHealth = {
  projectId: string;
  window: { key: string; seconds: number; from: string; to: string };
  claimLatency: {
    samples: number;
    p50Seconds: number | null;
    p90Seconds: number | null;
    buckets: KaneoAssignmentLatencyBucket[];
    taskIds: string[];
  };
  unclaimed: {
    count: number;
    claimDeadlineSeconds: number;
    tasks: KaneoAssignmentUnclaimedTask[];
  };
  pastDeadline: { count: number; taskIds: string[] };
  releases: {
    count: number;
    abandonedCount: number;
    records: { activityId: string; taskId: string | null; createdAt: string; reason: string }[];
  };
  gateCoverage: { covered: boolean; roles: KaneoAssignmentGateRole[] };
  attribution: {
    human: number;
    agent: number;
    system: number;
    unknown: number;
    total: number;
    bySource: Record<string, number>;
  };
};
