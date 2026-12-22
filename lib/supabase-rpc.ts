import { getChatGPTUser } from "../app/chatgpt-auth";
import { ACCESS, cookieValue, activeRole } from "./employee-auth";
import { SUPABASE_URL } from "./supabase-config";
import { workspaceDatabase } from "./database";
import { env } from "./runtime-env";
import { checkRateLimit, clientIp } from "./rate-limit";
import { isSameOrigin, readBoundedJson } from "./validation";

export type AuthedContext = {
  email: string;
  userId: string;
  role: "Admin" | "HR" | "Manager" | "Employee";
  employeeId: string;
  token: string;
  publishableKey: string;
};

export function jsonResponse(data: unknown, status = 200): Response {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}

export async function requireAuthedContext(
  req: Request,
  options: { requireWriteOrigin?: boolean; allowedRoles?: readonly string[]; featureFlagV2?: boolean } = {}
): Promise<{ ok: true; ctx: AuthedContext } | { ok: false; response: Response }> {
  if (options.featureFlagV2 !== false && process.env.EMS_WORKPLACE_V2 !== "true") {
    return { ok: false, response: jsonResponse({ error: "Enterprise modules are not enabled in this environment." }, 404) };
  }
  if (options.requireWriteOrigin && !isSameOrigin(req)) {
    return { ok: false, response: jsonResponse({ error: "Cross-origin writes are prohibited." }, 403) };
  }

  const user = await getChatGPTUser();
  if (!user) {
    return { ok: false, response: jsonResponse({ error: "Sign in to access this module." }, 401) };
  }

  const rl = checkRateLimit({ key: `api:${clientIp(req)}:${user.userId}`, limit: 120, windowMs: 60_000 });
  if (!rl.allowed) {
    return { ok: false, response: jsonResponse({ error: "Too many requests. Please slow down." }, 429) };
  }

  const token = cookieValue(req.headers.get("cookie"), ACCESS);
  const publishableKey = process.env.EMS_SUPABASE_PUBLISHABLE_KEY || "";
  if (!token || !publishableKey) {
    return { ok: false, response: jsonResponse({ error: "Workspace data service is unavailable." }, 503) };
  }

  let role: AuthedContext["role"] = "Employee";
  let employeeId = "";
  const owner = env.WORKSPACE_OWNER_EMAIL?.trim().toLowerCase();
  if (owner && user.email.trim().toLowerCase() === owner) {
    role = "Admin";
    employeeId = process.env.EMS_OWNER_ATTENDANCE_ID?.trim() || (process.env.EMS_ENVIRONMENT === "production" ? "TBH-EMP-003" : "");
  } else {
    const db = await workspaceDatabase(env);
    if (!db) return { ok: false, response: jsonResponse({ error: "Database unavailable." }, 503) };
    const r = await activeRole(env, db, {
      userId: user.userId,
      email: user.email,
      displayName: user.displayName,
      fullName: user.fullName,
      aal: "aal1",
      rotationDone: true,
      forceRotation: false,
      factors: [],
    });
    if (!r || !["Admin", "HR", "Manager", "Employee"].includes(r)) {
      return { ok: false, response: jsonResponse({ error: "Active company role required." }, 403) };
    }
    role = r as AuthedContext["role"];
    const m = await db
      .prepare("SELECT employee_id FROM workspace_members WHERE email=? AND active=1")
      .bind(user.email.trim().toLowerCase())
      .first<{ employee_id: string }>();
    employeeId = m?.employee_id || "";
  }

  if (options.allowedRoles && !options.allowedRoles.includes(role)) {
    return { ok: false, response: jsonResponse({ error: "Insufficient role permissions for this action." }, 403) };
  }

  return {
    ok: true,
    ctx: { email: user.email.trim().toLowerCase(), userId: user.userId, role, employeeId, token, publishableKey },
  };
}

/** Strict allowlisted PostgREST request executed with the caller's own verified JWT so RLS applies. */
export async function restQuery<T = unknown>(
  ctx: AuthedContext,
  tableAndQuery: string,
  options: { method?: "GET" | "POST" | "PATCH" | "DELETE"; body?: unknown; prefer?: string } = {},
  transport: typeof fetch = fetch
): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string }> {
  if (!/^[a-z0-9_]+(\?[A-Za-z0-9_.,=&():%*-]*)?$/.test(tableAndQuery)) {
    return { ok: false, status: 400, error: "Invalid data resource path." };
  }
  const method = options.method ?? "GET";
  const headers: Record<string, string> = {
    apikey: ctx.publishableKey,
    Authorization: "Bearer " + ctx.token,
    "Content-Type": "application/json",
  };
  if (options.prefer) headers.Prefer = options.prefer;

  try {
    const res = await transport(`${SUPABASE_URL}/rest/v1/${tableAndQuery}`, {
      method,
      headers,
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
      redirect: "error",
    });

    if (res.ok) {
      if (res.status === 204) return { ok: true, data: [] as unknown as T };
      const text = await res.text();
      return { ok: true, data: (text ? JSON.parse(text) : []) as T };
    }
    const errPayload = (await res.json().catch(() => ({}))) as { message?: string; code?: string };
    const status = res.status === 401 ? 401 : res.status === 403 ? 403 : res.status === 409 ? 409 : res.status === 400 ? 400 : 503;
    return {
      ok: false,
      status,
      error: status === 403 ? "Permission denied by security policy." : status === 409 ? "Record conflicts with existing data." : status === 400 ? (errPayload.message || "Invalid request.") : "Service temporarily unavailable.",
    };
  } catch {
    return { ok: false, status: 503, error: "Database service temporarily unavailable." };
  }
}

export async function rpcCall<T = unknown>(
  ctx: AuthedContext,
  rpcName: string,
  params: Record<string, unknown>,
  transport: typeof fetch = fetch
): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string }> {
  if (!/^ems_[a-z0-9_]{2,64}$/.test(rpcName)) {
    return { ok: false, status: 400, error: "Unsupported operation." };
  }
  try {
    const res = await transport(`${SUPABASE_URL}/rest/v1/rpc/${rpcName}`, {
      method: "POST",
      headers: {
        apikey: ctx.publishableKey,
        Authorization: "Bearer " + ctx.token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(params),
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
      redirect: "error",
    });
    if (res.ok) {
      return { ok: true, data: (await res.json()) as T };
    }
    const errPayload = (await res.json().catch(() => ({}))) as { message?: string };
    const status = res.status === 403 ? 403 : res.status === 400 ? 400 : 503;
    return { ok: false, status, error: status === 400 && errPayload.message ? errPayload.message : status === 403 ? "Permission denied." : "Service temporarily unavailable." };
  } catch {
    return { ok: false, status: 503, error: "Database service temporarily unavailable." };
  }
}

export { readBoundedJson };
