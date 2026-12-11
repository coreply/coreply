import { createMiddleware } from "hono/factory";
import { auth } from "./auth";

export const requireSession = createMiddleware<{
  Bindings: Env;
  Variables: { session: typeof auth.$Infer.Session };
}>(async (c, next) => {
  const { headers, response: session } = await auth.api.getSession({
    headers: c.req.raw.headers,
    returnHeaders: true,
  });
  // Forward session renewal and expired-cookie cleanup to the WebView/browser.
  for (const cookie of headers.getSetCookie()) {
    c.header("Set-Cookie", cookie, { append: true });
  }
  if (!session) return c.json({ error: "Unauthorized" }, 401);
  c.set("session", session);
  await next();
});
