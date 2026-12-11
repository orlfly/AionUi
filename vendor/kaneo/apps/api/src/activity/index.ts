import { eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../database";
import { agentTable } from "../database/schema";
import { subscribeToEvent } from "../events";
import {
  apiRouter,
  createRoute,
  errorResponse,
  jsonResponse,
  z,
} from "../openapi";
import { requireWorkspacePermission } from "../utils/require-workspace-permission";
import { workspaceAccess } from "../utils/workspace-access-middleware";
import { agentProjectScope } from "../utils/agent-project-scope";
import { actorFromContext } from "../task/task-actor";
import createActivity from "./controllers/create-activity";
import createComment from "./controllers/create-comment";
import deleteComment from "./controllers/delete-comment";
import getActivities, {
  getActivitiesFromProjectId,
} from "./controllers/get-activities";
import updateComment from "./controllers/update-comment";
import {
  activityListSchema,
  activityPageSchema,
  activitySchema,
} from "./response";
import {
  createActivityBody,
  createCommentBody,
  deleteCommentBody,
  taskIdParam,
  updateCommentBody,
} from "./schema";

const getActivitiesRoute = createRoute({
  method: "get",
  operationId: "getActivities",
  path: "/{taskId}",
  tags: ["Activity"],
  summary: "Get task activity",
  description:
    "Get a task's full activity feed, newest first: comments alongside system events such as status and assignee changes.",
  middleware: [workspaceAccess.fromTaskId()] as const,
  request: { params: taskIdParam },
  responses: {
    200: jsonResponse("List of activities for the task", activityListSchema),
    400: errorResponse(
      "Unknown task, or its workspace could not be determined",
    ),
    403: errorResponse("No access to the task's workspace"),
  },
});

const historyQuery = z.object({
  cursor: z.string().optional().openapi({
    description: "Opaque cursor from a previous page's `nextCursor`.",
  }),
  limit: z.coerce.number().int().min(1).max(200).optional().openapi({
    description: "Page size, default 50, maximum 200.",
  }),
});

const taskHistoryRoute = createRoute({
  method: "get",
  operationId: "getTaskHistoryPage",
  path: "/history/{taskId}",
  tags: ["Activity"],
  summary: "Page a task's durable history",
  description:
    "Cursor-paged, newest first. Records are written inside the mutation transaction, so this is the durable record of every change to the task.",
  middleware: [workspaceAccess.fromTaskId()] as const,
  request: { params: taskIdParam, query: historyQuery },
  responses: {
    200: jsonResponse("One page of task history", activityPageSchema),
    400: errorResponse("Unknown task, or its workspace could not be determined"),
    403: errorResponse("No access to the task's workspace"),
  },
});

const projectHistoryRoute = createRoute({
  method: "get",
  operationId: "getProjectHistoryPage",
  path: "/project/{projectId}",
  tags: ["Activity"],
  summary: "Page a project's durable history",
  description:
    "Cursor-paged project audit feed, newest first. It includes records of deleted tasks, which keep their project scope after the task row is gone.",
  middleware: [workspaceAccess.fromProjectId()] as const,
  request: {
    params: z.object({ projectId: z.string() }),
    query: historyQuery,
  },
  responses: {
    200: jsonResponse("One page of project history", activityPageSchema),
    403: errorResponse("No access to the project's workspace"),
  },
});

const createActivityRoute = createRoute({
  method: "post",
  operationId: "createActivity",
  path: "/create",
  tags: ["Activity"],
  summary: "Create activity",
  description:
    "Record a system-generated event on a task. Most events are written by the server itself; this exists for importers and integrations.",
  middleware: [
    workspaceAccess.fromTaskId(),
    requireWorkspacePermission({ task: ["update"] }),
  ] as const,
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: createActivityBody } },
    },
  },
  responses: {
    200: jsonResponse("The created activity", activitySchema),
    400: {
      description:
        "Invalid body, unknown task, or comment activity submitted through the generic endpoint",
      content: {
        "text/plain": { schema: z.string() },
        "application/json": { schema: z.object({ message: z.string() }) },
      },
    },
    403: errorResponse(
      "No workspace access, or missing task:update permission",
    ),
  },
});

const createCommentRoute = createRoute({
  method: "post",
  operationId: "createComment",
  path: "/comment",
  tags: ["Activity"],
  summary: "Create comment",
  description:
    "Add a comment to a task. Equivalent to POST /comment/{taskId}, kept for the activity-feed client.",
  middleware: [
    workspaceAccess.fromTaskId(),
    requireWorkspacePermission({ task: ["update"] }),
  ] as const,
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: createCommentBody } },
    },
  },
  responses: {
    200: jsonResponse("The created comment", activitySchema),
    400: errorResponse("Invalid body, or unknown task"),
    403: errorResponse(
      "No workspace access, or missing task:update permission",
    ),
  },
});

const updateCommentRoute = createRoute({
  method: "put",
  operationId: "updateComment",
  path: "/comment",
  tags: ["Activity"],
  summary: "Update comment",
  description: "Edit a comment. Only the comment's author may do this.",
  middleware: [workspaceAccess.fromActivity("activityId")] as const,
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: updateCommentBody } },
    },
  },
  responses: {
    200: jsonResponse("The updated comment", activitySchema),
    400: errorResponse("Invalid body, or unknown activity"),
    403: errorResponse("Not the author, or no access to the workspace"),
    404: errorResponse("Comment not found"),
  },
});

const deleteCommentRoute = createRoute({
  method: "delete",
  operationId: "deleteComment",
  path: "/comment",
  tags: ["Activity"],
  summary: "Delete comment",
  description: "Delete a comment. Only the comment's author may do this.",
  middleware: [workspaceAccess.fromActivity("activityId")] as const,
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: deleteCommentBody } },
    },
  },
  responses: {
    200: jsonResponse("The deleted comment", activitySchema),
    400: errorResponse("Invalid body, or unknown activity"),
    403: errorResponse("Not the author, or no access to the workspace"),
    404: errorResponse("Comment not found"),
  },
});

const activityRouter = apiRouter();
activityRouter.use("*", agentProjectScope());

const activity = activityRouter
  .openapi(getActivitiesRoute, async (c) =>
    c.json((await getActivities(c.req.valid("param").taskId)).items, 200),
  )
  .openapi(taskHistoryRoute, async (c) => {
    const { taskId } = c.req.valid("param");
    const { cursor, limit } = c.req.valid("query");
    return c.json(await getActivities(taskId, { cursor, limit }), 200);
  })
  .openapi(projectHistoryRoute, async (c) => {
    const { projectId } = c.req.valid("param");
    const { cursor, limit } = c.req.valid("query");
    return c.json(
      await getActivitiesFromProjectId(projectId, { cursor, limit }),
      200,
    );
  })
  .openapi(createActivityRoute, async (c) => {
    const { taskId, message, type, eventData } = c.req.valid("json");
    if (type === "comment") {
      throw new HTTPException(400, {
        res: c.json(
          { message: "Use the comment endpoint to create comments" },
          400,
        ),
      });
    }
    return c.json(
      await createActivity(
        taskId,
        type,
        c.get("userId"),
        message,
        eventData,
        actorFromContext(c),
      ),
      200,
    );
  })
  .openapi(createCommentRoute, async (c) => {
    const { taskId, comment } = c.req.valid("json");
    return c.json(
      await createComment(
        taskId,
        c.get("userId"),
        comment,
        undefined,
        actorFromContext(c),
      ),
      200,
    );
  })
  .openapi(updateCommentRoute, async (c) => {
    const { activityId, comment } = c.req.valid("json");
    return c.json(
      await updateComment(c.get("userId"), activityId, comment),
      200,
    );
  })
  .openapi(deleteCommentRoute, async (c) =>
    c.json(
      await deleteComment(c.get("userId"), c.req.valid("json").activityId),
      200,
    ),
  );

// Task history is written inside the mutation transaction by
// `writeTaskRecord`, so these events are notification and integration fan-out
// only. A missing subscriber can no longer lose an audit record.

export default activity;
