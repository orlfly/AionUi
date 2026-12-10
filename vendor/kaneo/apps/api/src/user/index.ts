import { HTTPException } from "hono/http-exception";
import {
  apiRouter,
  createRoute,
  errorResponse,
  jsonResponse,
} from "../openapi";
import { boundedRequestBody } from "../utils/bounded-request-body";
import { MAX_AVATAR_BYTES, MAX_AVATAR_REQUEST_BYTES } from "./avatar";
import deleteAvatar from "./controllers/delete-avatar";
import { getCurrentUser } from "./controllers/get-current-user";
import saveAvatar from "./controllers/save-avatar";
import {
  avatarDeletedSchema,
  avatarSchema,
  currentUserSchema,
} from "./response";
import { uploadAvatarBody } from "./schema";

const currentUserRoute = createRoute({
  method: "get",
  operationId: "getCurrentUser",
  path: "/me",
  tags: ["User"],
  summary: "Get current user",
  description:
    "Return the caller identity. An agent token resolves to the roster agent it acts as, so an agent can tell which identity its writes are attributed to; a session resolves to the signed-in user.",
  responses: {
    200: jsonResponse("The caller identity", currentUserSchema),
    401: errorResponse("Unauthorized"),
  },
});

const uploadAvatarRoute = createRoute({
  method: "put",
  operationId: "uploadUserAvatar",
  path: "/avatar",
  tags: ["User"],
  summary: "Upload avatar",
  description: `Store a base64 encoded avatar (PNG, JPEG, or WebP, up to ${Math.floor(
    MAX_AVATAR_BYTES / 1024,
  )}KB) for the current user and return its public URL. Replaces any existing avatar.`,
  middleware: [boundedRequestBody(MAX_AVATAR_REQUEST_BYTES)] as const,
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: uploadAvatarBody } },
    },
  },
  responses: {
    200: jsonResponse("Avatar stored", avatarSchema),
    408: errorResponse("Request body timed out"),
    413: errorResponse("Request body exceeds the upload limit"),
    400: errorResponse(
      "Unsupported content type, malformed base64, or too large",
    ),
  },
});

const deleteAvatarRoute = createRoute({
  method: "delete",
  operationId: "deleteUserAvatar",
  path: "/avatar",
  tags: ["User"],
  summary: "Delete avatar",
  description:
    "Remove the uploaded avatar of the current user. Succeeds even when there was nothing to remove.",
  responses: {
    200: jsonResponse("Avatar removed", avatarDeletedSchema),
  },
});

const user = apiRouter()
  .openapi(currentUserRoute, async (c) => {
    const apiKey = c.get("apiKey");
    const metadata = (apiKey?.metadata ?? null) as {
      agentId?: string | null;
      agentRole?: string | null;
    } | null;
    const current = await getCurrentUser({
      userId: c.get("userId"),
      agentId: metadata?.agentId ?? null,
      agentRole: metadata?.agentRole ?? null,
    });
    if (!current) {
      throw new HTTPException(401, { message: "Unauthorized" });
    }
    return c.json(current, 200);
  })
  .openapi(uploadAvatarRoute, async (c) => {
    const { contentType, data } = c.req.valid("json");
    try {
      return c.json(
        await saveAvatar({ userId: c.get("userId"), contentType, data }),
        200,
      );
    } catch (error) {
      throw new HTTPException(400, {
        message:
          error instanceof Error ? error.message : "Invalid avatar upload",
      });
    }
  })
  .openapi(deleteAvatarRoute, async (c) =>
    c.json(await deleteAvatar(c.get("userId")), 200),
  );

export default user;
