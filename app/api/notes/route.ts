import { requireAuthedContext, restQuery, jsonResponse, readBoundedJson } from "../../../lib/supabase-rpc";
import { isUuid, isCleanString, isEmail, isEnumValue, normalizeEmail, validateStringArray } from "../../../lib/validation";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await requireAuthedContext(req);
  if (!auth.ok) return auth.response;
  const r = await restQuery(auth.ctx, "ems_notes?order=pinned.desc,updated_at.desc&limit=300");
  return r.ok ? jsonResponse({ notes: r.data }) : jsonResponse({ error: r.error }, r.status);
}

export async function POST(req: Request) {
  const auth = await requireAuthedContext(req, { requireWriteOrigin: true });
  if (!auth.ok) return auth.response;
  const parsed = await readBoundedJson(req, 64_000);
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);
  const b = parsed.data;
  const action = String(b.action || "");

  if (action === "create") {
    if (!isCleanString(b.title, 1, 200)) return jsonResponse({ error: "Note title is required." }, 400);
    const r = await restQuery(auth.ctx, "ems_notes", {
      method: "POST",
      prefer: "return=representation",
      body: {
        owner_email: auth.ctx.email,
        title: String(b.title).trim(),
        content: typeof b.content === "string" ? b.content.slice(0, 50_000) : "",
        checklist: Array.isArray(b.checklist) ? b.checklist.slice(0, 100) : [],
        category: typeof b.category === "string" ? b.category.trim().slice(0, 60) || "General" : "General",
        tags: validateStringArray(b.tags, 20, 40) ? b.tags : [],
        pinned: b.pinned === true,
      },
    });
    return r.ok ? jsonResponse({ note: r.data }, 201) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "update") {
    if (!isUuid(b.id)) return jsonResponse({ error: "Invalid note ID." }, 400);
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (isCleanString(b.title, 1, 200)) patch.title = String(b.title).trim();
    if (typeof b.content === "string") patch.content = b.content.slice(0, 50_000);
    if (Array.isArray(b.checklist)) patch.checklist = b.checklist.slice(0, 100);
    if (typeof b.category === "string") patch.category = b.category.trim().slice(0, 60) || "General";
    if (validateStringArray(b.tags, 20, 40)) patch.tags = b.tags;
    if (typeof b.pinned === "boolean") patch.pinned = b.pinned;
    if (typeof b.archived === "boolean") patch.archived = b.archived;
    const r = await restQuery(auth.ctx, `ems_notes?id=eq.${b.id}`, { method: "PATCH", prefer: "return=representation", body: patch });
    return r.ok ? jsonResponse({ note: r.data }) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "delete") {
    if (!isUuid(b.id)) return jsonResponse({ error: "Invalid note ID." }, 400);
    const r = await restQuery(auth.ctx, `ems_notes?id=eq.${b.id}`, { method: "DELETE" });
    return r.ok ? jsonResponse({ ok: true }) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "share") {
    if (!isUuid(b.noteId) || !isEmail(b.email) || !isEnumValue(b.permission, ["view", "edit"] as const)) {
      return jsonResponse({ error: "Valid note ID, colleague email, and permission required." }, 400);
    }
    const r = await restQuery(auth.ctx, "ems_note_shares", {
      method: "POST",
      prefer: "resolution=merge-duplicates",
      body: { note_id: b.noteId, shared_with_email: normalizeEmail(b.email), permission: b.permission },
    });
    return r.ok ? jsonResponse({ ok: true }) : jsonResponse({ error: r.error }, r.status);
  }

  return jsonResponse({ error: "Unknown note action." }, 400);
}
