import { requireAuthedContext, restQuery, jsonResponse, readBoundedJson } from "../../../lib/supabase-rpc";
import { isUuid, isCleanString, isEmail, isEnumValue, normalizeEmail } from "../../../lib/validation";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await requireAuthedContext(req);
  if (!auth.ok) return auth.response;
  const convId = new URL(req.url).searchParams.get("conversationId");
  if (convId) {
    if (!isUuid(convId)) return jsonResponse({ error: "Invalid conversation ID." }, 400);
    const [msgs, members] = await Promise.all([
      restQuery(auth.ctx, `ems_messages?conversation_id=eq.${convId}&deleted_at=is.null&order=created_at.asc&limit=200`),
      restQuery(auth.ctx, `ems_conversation_members?conversation_id=eq.${convId}`),
    ]);
    if (!msgs.ok) return jsonResponse({ error: msgs.error }, msgs.status);
    return jsonResponse({ messages: msgs.data, members: members.ok ? members.data : [] });
  }
  const convs = await restQuery(auth.ctx, "ems_conversations?order=created_at.desc&limit=100");
  return convs.ok ? jsonResponse({ conversations: convs.data }) : jsonResponse({ error: convs.error }, convs.status);
}

export async function POST(req: Request) {
  const auth = await requireAuthedContext(req, { requireWriteOrigin: true });
  if (!auth.ok) return auth.response;
  const parsed = await readBoundedJson(req, 32_000);
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);
  const b = parsed.data;
  const action = String(b.action || "");

  if (action === "create-conversation") {
    if (!isEnumValue(b.kind, ["direct", "group", "department", "project"] as const)) {
      return jsonResponse({ error: "Invalid conversation kind." }, 400);
    }
    const membersRaw = Array.isArray(b.members) ? b.members : [];
    const memberEmails = [...new Set([auth.ctx.email, ...membersRaw.filter(isEmail).map(normalizeEmail)])].slice(0, 50);
    if (b.kind === "direct" && memberEmails.length < 2) return jsonResponse({ error: "Select another team member for a direct message." }, 400);
    const r = await restQuery<{ id: string }[]>(auth.ctx, "ems_conversations", {
      method: "POST",
      prefer: "return=representation",
      body: {
        kind: b.kind,
        title: typeof b.title === "string" ? b.title.trim().slice(0, 120) : "",
        department_ref: typeof b.departmentRef === "string" ? b.departmentRef.trim().slice(0, 80) : null,
        project_id: isUuid(b.projectId) ? b.projectId : null,
        created_by_email: auth.ctx.email,
      },
    });
    if (!r.ok) return jsonResponse({ error: r.error }, r.status);
    const createdId = Array.isArray(r.data) ? r.data[0]?.id : undefined;
    if (createdId) {
      for (const mEmail of memberEmails) {
        await restQuery(auth.ctx, "ems_conversation_members", {
          method: "POST",
          body: { conversation_id: createdId, member_email: mEmail },
        });
      }
    }
    return jsonResponse({ conversation: r.data }, 201);
  }

  if (action === "send") {
    if (!isUuid(b.conversationId) || !isCleanString(b.body, 1, 8000)) return jsonResponse({ error: "Conversation ID and message body required." }, 400);
    const r = await restQuery(auth.ctx, "ems_messages", {
      method: "POST",
      prefer: "return=representation",
      body: {
        conversation_id: b.conversationId,
        sender_email: auth.ctx.email,
        reply_to_id: isUuid(b.replyToId) ? b.replyToId : null,
        body: String(b.body).trim(),
      },
    });
    return r.ok ? jsonResponse({ message: r.data }, 201) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "edit") {
    if (!isUuid(b.id) || !isCleanString(b.body, 1, 8000)) return jsonResponse({ error: "Message ID and updated text required." }, 400);
    const r = await restQuery(auth.ctx, `ems_messages?id=eq.${b.id}`, {
      method: "PATCH",
      body: { body: String(b.body).trim(), edited_at: new Date().toISOString() },
    });
    return r.ok ? jsonResponse({ ok: true }) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "delete") {
    if (!isUuid(b.id)) return jsonResponse({ error: "Invalid message ID." }, 400);
    const r = await restQuery(auth.ctx, `ems_messages?id=eq.${b.id}`, { method: "PATCH", body: { deleted_at: new Date().toISOString() } });
    return r.ok ? jsonResponse({ ok: true }) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "mark-read") {
    if (!isUuid(b.conversationId)) return jsonResponse({ error: "Invalid conversation ID." }, 400);
    const r = await restQuery(auth.ctx, `ems_conversation_members?conversation_id=eq.${b.conversationId}&member_email=eq.${encodeURIComponent(auth.ctx.email)}`, {
      method: "PATCH",
      body: { last_read_at: new Date().toISOString() },
    });
    return r.ok ? jsonResponse({ ok: true }) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "toggle-mute") {
    if (!isUuid(b.conversationId) || typeof b.muted !== "boolean") return jsonResponse({ error: "Invalid mute update." }, 400);
    const r = await restQuery(auth.ctx, `ems_conversation_members?conversation_id=eq.${b.conversationId}&member_email=eq.${encodeURIComponent(auth.ctx.email)}`, {
      method: "PATCH",
      body: { muted: b.muted },
    });
    return r.ok ? jsonResponse({ ok: true }) : jsonResponse({ error: r.error }, r.status);
  }

  return jsonResponse({ error: "Unknown messaging action." }, 400);
}
