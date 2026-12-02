import { auth } from "../auth";

export function getUserSession(headers: Headers) {
  const sessionHeaders = new Headers(headers);
  return auth.api.getSession({ headers: sessionHeaders });
}
