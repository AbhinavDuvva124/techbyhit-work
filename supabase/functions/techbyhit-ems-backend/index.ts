// Vercel's token is configured as a secret in Vercel. Supabase stores only its digest.
// The fresh Supabase API key remains within the Supabase Edge runtime.
// Deploy checklist: replace the TOKEN_HASH placeholder below with the lowercase hex SHA-256 of EMS_BRIDGE_TOKEN.
const TOKEN_HASH = "__BRIDGE_TOKEN_SHA256__";
const DEFAULT_OWNER = "abhinavkumar89456@gmail.com";
const DEFAULT_URL_BASE = "https://fbjbieargezrbcndqgym.supabase.co";
const OWNER = (typeof Deno !== "undefined" ? Deno.env.get("EMS_OWNER_EMAIL") : undefined)?.trim().toLowerCase() || DEFAULT_OWNER;
const URL_BASE = (typeof Deno !== "undefined" ? Deno.env.get("EMS_SUPABASE_URL") : undefined)?.trim().replace(/\/+$/, "") || DEFAULT_URL_BASE;
const LIMIT = 4 * 1024 * 1024;
const BACKUP_BUCKET = "techbyhit-ems-private-backups";
const FILES_BUCKET = "techbyhit-ems-private-files";
const backupPath = (path: unknown): path is string =>
  typeof path === "string" && /^workspace-backups\/\d{4}-\d{2}-\d{2}T[0-9-]+Z-[a-f0-9-]{36}\.json$/.test(path);
const filePathValid = (path: unknown): path is string =>
  typeof path === "string" &&
  path.length >= 10 &&
  path.length <= 240 &&
  !path.includes("..") &&
  !path.startsWith("/") &&
  /^(bugs|tasks|projects|leave|meetings|messages|notes|profiles|recruitment|documents|expenses|mail)\/[A-Za-z0-9_/-]+\.[A-Za-z0-9]{1,10}$/.test(path);

async function storage(path: string, method: string, body?: unknown) {
  return fetch(URL_BASE + "/storage/v1/" + path, {
    method,
    headers: {
      apikey: key(),
      ...(key().startsWith("eyJ") ? { Authorization: "Bearer " + key() } : {}),
      "Content-Type": "application/json",
      "x-upsert": "false",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    redirect: "error",
    signal: AbortSignal.timeout(20000),
  });
}

async function bucketPrivate(name: string) {
  const r = await storage("bucket/" + name, "GET");
  if (!r.ok) return false;
  const b = await r.json();
  return b.id === name && b.public === false;
}

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });

function matchHex(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function authenticated(req: Request) {
  const t = req.headers.get("x-ems-backend-token") || "";
  if (!/^[a-f0-9]{64}$/.test(t)) return false;
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)));
  return matchHex(Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join(""), TOKEN_HASH);
}

function key() {
  const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
  const k =
    keys.techbyhit_ems_vercel ||
    Object.values(keys).find((x) => typeof x === "string" && x.startsWith("sb_secret_")) ||
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (typeof k !== "string" || !(k.startsWith("sb_secret_") || k.startsWith("eyJ"))) {
    throw new Error("Backend configuration unavailable");
  }
  return k;
}

type RpcBatch = { results: Record<string, unknown>[]; success: boolean }[];

async function request(path: string, body: unknown) {
  // Only literal endpoint paths inside URL_BASE are passed here. No caller-controlled URLs.
  const result = await fetch(URL_BASE + path, {
    method: "POST",
    headers: {
      apikey: key(),
      ...(key().startsWith("eyJ") ? { Authorization: "Bearer " + key() } : {}),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  if (!result.ok) return { ok: false, status: result.status, data: null };
  return { ok: true, status: result.status, data: await result.json() };
}

const batch = (operations: unknown[]) => request("/rest/v1/rpc/ems_batch", { operations });
function record(x: unknown): x is Record<string, unknown> {
  return !!x && typeof x === "object" && !Array.isArray(x);
}
function emailValid(x: unknown): x is string {
  return typeof x === "string" && x.length <= 254 && x === x.trim().toLowerCase() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x);
}

async function workspaceEmail(email: string) {
  if (email === OWNER) return true;
  const r = await batch([{ query: "SELECT payload FROM workspace_state WHERE id=1", args: [] }]);
  if (!r.ok) return false;
  const payload = (r.data as RpcBatch)?.[0]?.results?.[0]?.payload;
  const state = typeof payload === "string" ? JSON.parse(payload) : payload;
  return (
    record(state) &&
    Array.isArray(state.employees) &&
    state.employees.some((e: unknown) => record(e) && e.status === "Active" && String(e.email).trim().toLowerCase() === email)
  );
}

Deno.serve(async (req: Request) => {
  try {
    if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);
    // Authenticate before reading body or making any privileged request.
    if (!await authenticated(req)) return reply({ error: "Unauthorized" }, 401);
    const raw = await req.text();
    if (raw.length > LIMIT) return reply({ error: "Request too large" }, 413);
    const input = JSON.parse(raw);
    if (!record(input) || !record(input.body)) return reply({ error: "Invalid request" }, 400);
    const b = input.body;

    if (input.operation === "backup_put" || input.operation === "backup_get") {
      if (!backupPath(b.path)) return reply({ error: "Invalid backup path" }, 400);
      if (!await bucketPrivate(BACKUP_BUCKET)) return reply({ error: "Private backup bucket unavailable" }, 503);
      const path = "object/" + BACKUP_BUCKET + "/" + b.path;
      if (input.operation === "backup_put") {
        if (
          typeof b.body !== "string" ||
          b.body.length > 3600000 ||
          !record(b.metadata) ||
          typeof b.metadata.sha256 !== "string" ||
          !/^[a-f0-9]{64}$/.test(b.metadata.sha256)
        ) {
          return reply({ error: "Invalid backup envelope" }, 400);
        }
        const digest = Array.from(
          new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(b.body))),
          (x) => x.toString(16).padStart(2, "0")
        ).join("");
        if (!matchHex(digest, b.metadata.sha256)) return reply({ error: "Invalid checksum" }, 400);
        const r = await storage(path, "POST", { body: b.body, metadata: b.metadata });
        return r.ok ? reply({ ok: true }) : reply({ error: "Backup upload failed" }, 503);
      }
      const r = await storage(path, "GET");
      if (!r.ok) return reply({ error: "Backup unavailable" }, r.status === 404 || r.status === 400 ? 404 : 503);
      return reply(await r.json());
    }

    if (input.operation === "backup_relational") {
      const r = await request("/rest/v1/rpc/ems_export_relational_backup", {});
      return r.ok ? reply(r.data) : reply({ error: "Relational backup unavailable" }, r.status);
    }

    if (input.operation === "storage_sign_upload" || input.operation === "storage_sign_download" || input.operation === "storage_remove") {
      if (!filePathValid(b.path)) return reply({ error: "Invalid storage path" }, 400);
      if (!await bucketPrivate(FILES_BUCKET)) return reply({ error: "Private attachments bucket unavailable" }, 503);
      if (input.operation === "storage_sign_upload") {
        const r = await storage("object/upload/sign/" + FILES_BUCKET + "/" + b.path, "POST", {});
        if (!r.ok) return reply({ error: "Upload URL unavailable" }, 503);
        return reply(await r.json());
      }
      if (input.operation === "storage_sign_download") {
        const expiresIn = typeof b.expiresIn === "number" && b.expiresIn >= 30 && b.expiresIn <= 900 ? Math.floor(b.expiresIn) : 300;
        const r = await storage("object/sign/" + FILES_BUCKET + "/" + b.path, "POST", { expiresIn });
        if (!r.ok) return reply({ error: "Download URL unavailable" }, 503);
        return reply(await r.json());
      }
      const r = await storage("object/" + FILES_BUCKET, "DELETE", { prefixes: [b.path] });
      return r.ok ? reply({ ok: true }) : reply({ error: "Delete failed" }, 503);
    }

    if (input.operation === "health") {
      const r = await batch([{ query: "SELECT payload FROM workspace_state WHERE id=1", args: [] }]);
      const healthy = r.ok && Array.isArray(r.data) && r.data[0]?.success === true && r.data[0]?.results?.length === 1;
      return reply({ ready: healthy }, healthy ? 200 : 503);
    }

    if (input.operation === "db_batch") {
      if (
        !Array.isArray(b.operations) ||
        b.operations.length < 1 ||
        b.operations.length > 10 ||
        b.operations.some((x) => !record(x) || typeof x.query !== "string" || x.query.length > 4000 || !Array.isArray(x.args))
      ) {
        return reply({ error: "Invalid batch" }, 400);
      }
      // ems_batch itself accepts a fixed, parameterized SQL allowlist.
      const r = await batch(b.operations);
      return r.ok ? reply(r.data) : reply({ error: "Workspace operation failed" }, r.status);
    }

    if (input.operation === "create_user") {
      if (!emailValid(b.email) || typeof b.password !== "string" || b.password.length < 12 || b.password.length > 128 || !await workspaceEmail(b.email)) {
        return reply({ error: "Account not eligible" }, 403);
      }
      const r = await request("/auth/v1/admin/users", { email: b.email, password: b.password, email_confirm: true });
      // No auth metadata or provider details are returned to the caller.
      if (!r.ok || !record(r.data) || typeof r.data.id !== "string") return reply({ error: "Account setup failed" }, r.ok ? 502 : r.status);
      return reply({ id: r.data.id, email: r.data.email });
    }

    if (input.operation === "password_link") {
      if (!emailValid(b.email) || !await workspaceEmail(b.email)) return reply({ error: "Account not eligible" }, 403);
      const r = await request("/auth/v1/admin/generate_link", { email: b.email, type: "magiclink" });
      if (!r.ok || !record(r.data)) return reply({ error: "Password link unavailable" }, r.ok ? 502 : r.status);
      const hash = r.data.hashed_token || (record(r.data.properties) ? r.data.properties.hashed_token : undefined);
      return typeof hash === "string" ? reply({ hashed_token: hash }) : reply({ error: "Password link unavailable" }, 502);
    }

    if (input.operation === "password_rotated") {
      if (
        typeof b.password !== "string" ||
        b.password.length < 12 ||
        b.password.length > 128 ||
        typeof b.access_token !== "string" ||
        !/^[-A-Za-z0-9_.]{1,8192}$/.test(b.access_token)
      ) {
        return reply({ error: "Invalid session" }, 400);
      }
      const userResponse = await fetch(URL_BASE + "/auth/v1/user", {
        headers: { apikey: key(), Authorization: "Bearer " + b.access_token },
        redirect: "error",
        signal: AbortSignal.timeout(15000),
      });
      if (!userResponse.ok) return reply({ error: "Invalid session" }, 401);
      const user = await userResponse.json();
      if (!record(user) || typeof user.id !== "string" || !/^[0-9a-f-]{36}$/i.test(user.id) || !emailValid(user.email) || !await workspaceEmail(user.email)) {
        return reply({ error: "Invalid account" }, 403);
      }
      let claims;
      try {
        claims = JSON.parse(atob(b.access_token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
      } catch {
        return reply({ error: "Invalid session" }, 403);
      }
      if (claims.sub !== user.id) return reply({ error: "Invalid session" }, 403);
      // Password-only flow requires a fresh, independently verified password session for the same account.
      if (typeof b.password_proof === "string" && /^[-A-Za-z0-9_.]{1,8192}$/.test(b.password_proof)) {
        const check = await fetch(URL_BASE + "/auth/v1/user", {
          headers: { apikey: key(), Authorization: "Bearer " + b.password_proof },
          redirect: "error",
          signal: AbortSignal.timeout(15000),
        });
        if (!check.ok) return reply({ error: "Invalid password proof" }, 403);
        const proofUser = await check.json();
        let proof;
        try {
          proof = JSON.parse(atob(b.password_proof.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
        } catch {
          return reply({ error: "Invalid password proof" }, 403);
        }
        const now = Math.floor(Date.now() / 1000);
        if (
          proofUser.id !== user.id ||
          proof.sub !== user.id ||
          !Array.isArray(proof.amr) ||
          !proof.amr.some((a: { method?: string; timestamp?: number }) => a.method === "password" && Number.isInteger(a.timestamp) && (a.timestamp as number) >= now - 120 && (a.timestamp as number) <= now + 10)
        ) {
          return reply({ error: "Fresh password verification required" }, 403);
        }
      } else if (claims.aal !== "aal2" || user.email !== OWNER) {
        return reply({ error: "Authenticator required" }, 403);
      }
      const r = await fetch(URL_BASE + "/auth/v1/admin/users/" + user.id, {
        method: "PUT",
        headers: {
          apikey: key(),
          ...(key().startsWith("eyJ") ? { Authorization: "Bearer " + key() } : {}),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ password: b.password, app_metadata: { ems_password_rotation_v1: true } }),
        redirect: "error",
        signal: AbortSignal.timeout(15000),
      });
      return r.ok ? reply({ ok: true }) : reply({ error: "Could not record password change" }, 503);
    }

    if (input.operation === "complete_initial_member") {
      if (
        !emailValid(b.p_email) ||
        typeof b.p_auth_id !== "string" ||
        !/^[0-9a-f-]{36}$/i.test(b.p_auth_id) ||
        !["HR", "Manager", "Employee"].includes(String(b.p_role)) ||
        typeof b.p_employee_id !== "string" ||
        b.p_employee_id.length > 100
      ) {
        return reply({ error: "Invalid membership" }, 400);
      }
      const r = await request("/rest/v1/rpc/ems_complete_initial_member", {
        p_email: b.p_email,
        p_auth_id: b.p_auth_id,
        p_role: b.p_role,
        p_employee_id: b.p_employee_id,
      });
      return r.ok ? reply(r.data === true) : reply({ error: "Membership activation failed" }, r.status);
    }

    return reply({ error: "Unsupported operation" }, 400);
  } catch {
    return reply({ error: "Backend service unavailable" }, 503);
  }
});
