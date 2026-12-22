import { env } from "../../../lib/runtime-env";
import { getChatGPTUser } from "../../chatgpt-auth";
import { databaseConfig, workspaceDatabase, SupabaseRequestError } from "../../../lib/database";
import { verifiedBackup } from "../../../lib/backup";
export const dynamic = "force-dynamic";
const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" },
  });
const stateQuery = "SELECT payload, revision FROM workspace_state WHERE id=1";
const backupsQuery = "SELECT id,created_at,source,revision,size_bytes,status FROM workspace_backups ORDER BY created_at DESC LIMIT 100";
async function isOwner() {
  const user = await getChatGPTUser();
  const owner = env.WORKSPACE_OWNER_EMAIL?.trim().toLowerCase();
  return !!(user && owner && user.email.trim().toLowerCase() === owner);
}
export async function GET() {
  try {
    if (!await isOwner()) return json({ error: "Administrator access required." }, 403);
    const active = !!await databaseConfig(env);
    try {
      const db = await workspaceDatabase(env);
      const state = await db?.prepare(stateQuery).first<{ revision: number }>();
      if (!state) return json({ active, healthy: false, statusCode: "missing_workspace", error: "Workspace record unavailable. Retry the connection check or contact the administrator." });
      let backups;
      try { backups = await db?.prepare(backupsQuery).all(); } catch {}
      const latest = backups?.results.find((r: Record<string, unknown>) => r.status === "Completed") as { id: string; created_at: string } | undefined;
      let backupIntegrity = backups ? "No completed backup" : "Backup history could not be checked.";
      if (latest) {
        try {
          const row = await db!.prepare("SELECT object_key,created_at FROM workspace_backups WHERE id=? AND status='Completed'").bind(latest.id).first<{ object_key: string }>();
          const object = row && await env.BUCKET?.get(row.object_key);
          if (!object) throw Error("Backup missing");
          const verification = await verifiedBackup(object);
          backupIntegrity = verification.verified ? "Checksum verified" : "Readable legacy snapshot";
        } catch {
          backupIntegrity = "Backup file unavailable or invalid";
        }
      }
      return json({ active, healthy: true, statusCode: active ? "ready" : "not_activated", revision: state.revision, lastBackup: latest?.created_at ?? null, latestBackupStatus: (backups?.results[0] as { status?: string } | undefined)?.status ?? null, backupIntegrity });
    } catch (e) {
      const rejected = active && e instanceof SupabaseRequestError && (e.status === 401 || e.status === 403);
      return json({ active, healthy: false, statusCode: rejected ? "access_rejected" : "unavailable", error: rejected ? "Supabase rejected the portal's saved access. Check the key or its permissions." : "Database connection temporarily unavailable. Check again before changing any credentials." });
    }
  } catch {
    return json({ error: "Database status unavailable." }, 503);
  }
}
export async function POST() {
  if (!await isOwner()) return json({ error: "Administrator access required." }, 403);
  return json({ error: "Manage credentials securely in Vercel environment variables. Rotate the key there and redeploy." }, 405);
}
