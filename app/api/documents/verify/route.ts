import { env } from "../../../../lib/runtime-env";
import { workspaceDatabase } from "../../../../lib/database";
import { checkRateLimit, clientIp } from "../../../../lib/rate-limit";
import { jsonResponse } from "../../../../lib/supabase-rpc";

export const dynamic = "force-dynamic";

/**
 * Minimal-disclosure document verification endpoint.
 * NEVER exposes full letter contents, email addresses, salaries, or private identifiers.
 */
export async function GET(req: Request) {
  const rl = checkRateLimit({ key: `verify-doc:${clientIp(req)}`, limit: 20, windowMs: 60_000 });
  if (!rl.allowed) return jsonResponse({ error: "Too many verification requests." }, 429);

  const ref = (new URL(req.url).searchParams.get("ref") || "").trim().toUpperCase();
  if (!/^TBH-[A-Z0-9-]{4,40}$/.test(ref)) {
    return jsonResponse({ found: false, error: "Invalid document reference format." }, 400);
  }

  try {
    const db = await workspaceDatabase(env);
    if (!db) return jsonResponse({ error: "Verification service unavailable." }, 503);
    const row = await db.prepare("SELECT payload FROM workspace_state WHERE id=1").first<{ payload: string }>();
    if (!row) return jsonResponse({ found: false }, 404);
    const state = JSON.parse(row.payload);
    const doc = Array.isArray(state.letters)
      ? state.letters.find((d: Record<string, unknown>) => String(d.reference || "").toUpperCase() === ref && ["Issued", "Revoked"].includes(String(d.status)))
      : null;
    if (!doc) return jsonResponse({ found: false }, 404);

    // Return ONLY minimal verification metadata.
    return jsonResponse({
      found: true,
      reference: doc.reference,
      kind: doc.kind,
      status: doc.status,
      issuedDate: doc.date,
      company: doc.company || "TechbyHIT Private Limited",
    });
  } catch {
    return jsonResponse({ error: "Verification service temporarily unavailable." }, 503);
  }
}
