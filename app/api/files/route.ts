import { env } from "../../../lib/runtime-env";
import { bridgeRequest, validBridgeToken } from "../../../lib/ems-bridge";
import { requireAuthedContext, restQuery, jsonResponse, readBoundedJson } from "../../../lib/supabase-rpc";
import { isUuid, isEnumValue, isSafeId, isAllowedAttachment, isSafeFilename } from "../../../lib/validation";

export const dynamic = "force-dynamic";

const MODULES = ["bugs", "tasks", "projects", "leave", "meetings", "messages", "notes", "profiles", "recruitment", "documents", "expenses", "mail"] as const;

export async function GET(req: Request) {
  const auth = await requireAuthedContext(req);
  if (!auth.ok) return auth.response;
  const url = new URL(req.url);
  const mod = url.searchParams.get("module");
  const recordId = url.searchParams.get("recordId");
  const downloadId = url.searchParams.get("download");

  if (downloadId) {
    if (!isUuid(downloadId)) return jsonResponse({ error: "Invalid attachment ID." }, 400);
    // Fetch metadata under caller's own RLS first so ownership is enforced by Postgres!
    const meta = await restQuery<{ storage_path: string; file_name: string }[]>(auth.ctx, `ems_attachments?id=eq.${downloadId}&limit=1`);
    if (!meta.ok || !Array.isArray(meta.data) || !meta.data[0]) {
      return jsonResponse({ error: "Attachment not found or access denied." }, 404);
    }
    if (!validBridgeToken(env.EMS_BRIDGE_TOKEN)) {
      return jsonResponse({ error: "Private file gateway is not configured." }, 503);
    }
    const signed = await bridgeRequest(env.EMS_BRIDGE_TOKEN, "storage_sign_download", { path: meta.data[0].storage_path, expiresIn: 300 });
    if (!signed.ok) return jsonResponse({ error: "Could not create signed download URL." }, 503);
    const signedBody = (await signed.json()) as Record<string, unknown>;
    return jsonResponse({ ...signedBody, fileName: meta.data[0].file_name });
  }

  let query = "ems_attachments?order=created_at.desc&limit=100";
  if (mod && isEnumValue(mod, MODULES)) query += `&module=eq.${mod}`;
  if (recordId && isSafeId(recordId)) query += `&record_id=eq.${encodeURIComponent(recordId)}`;
  const r = await restQuery(auth.ctx, query);
  return r.ok ? jsonResponse({ files: r.data }) : jsonResponse({ error: r.error }, r.status);
}

export async function POST(req: Request) {
  const auth = await requireAuthedContext(req, { requireWriteOrigin: true });
  if (!auth.ok) return auth.response;
  const parsed = await readBoundedJson(req, 8192);
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);
  const b = parsed.data;
  const action = String(b.action || "");

  if (action === "request-upload") {
    const mod = b.module;
    const recordId = b.recordId;
    const fileName = typeof b.fileName === "string" ? isSafeFilename(b.fileName) : "";
    const mimeType = typeof b.mimeType === "string" ? b.mimeType.trim() : "";
    const sizeBytes = Number(b.sizeBytes);
    if (!isEnumValue(mod, MODULES) || !isSafeId(recordId) || !isAllowedAttachment(fileName, mimeType, sizeBytes)) {
      return jsonResponse({ error: "File type, extension, or size (max 10 MB) is not permitted." }, 400);
    }
    if (!validBridgeToken(env.EMS_BRIDGE_TOKEN)) {
      return jsonResponse({ error: "Private file gateway is not configured." }, 503);
    }
    const ext = fileName.includes(".") ? fileName.split(".").pop()!.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 10) : "bin";
    const storagePath = `${mod}/${recordId}/${crypto.randomUUID()}.${ext}`;
    const signed = await bridgeRequest(env.EMS_BRIDGE_TOKEN, "storage_sign_upload", { path: storagePath });
    if (!signed.ok) return jsonResponse({ error: "Upload URL unavailable." }, 503);
    const meta = await restQuery(auth.ctx, "ems_attachments", {
      method: "POST",
      prefer: "return=representation",
      body: {
        module: mod,
        record_id: recordId,
        storage_path: storagePath,
        file_name: fileName,
        mime_type: mimeType,
        size_bytes: sizeBytes,
        uploaded_by_email: auth.ctx.email,
        scan_status: "Skipped",
      },
    });
    if (!meta.ok) return jsonResponse({ error: meta.error }, meta.status);
    return jsonResponse({ attachment: meta.data, upload: await signed.json() }, 201);
  }

  if (action === "delete") {
    if (!isUuid(b.id)) return jsonResponse({ error: "Invalid attachment ID." }, 400);
    const meta = await restQuery<{ storage_path: string }[]>(auth.ctx, `ems_attachments?id=eq.${b.id}&limit=1`);
    if (!meta.ok || !Array.isArray(meta.data) || !meta.data[0]) return jsonResponse({ error: "Attachment not found or denied." }, 404);
    const del = await restQuery(auth.ctx, `ems_attachments?id=eq.${b.id}`, { method: "DELETE" });
    if (!del.ok) return jsonResponse({ error: del.error }, del.status);
    if (validBridgeToken(env.EMS_BRIDGE_TOKEN)) {
      await bridgeRequest(env.EMS_BRIDGE_TOKEN, "storage_remove", { path: meta.data[0].storage_path }).catch(() => {});
    }
    return jsonResponse({ ok: true });
  }

  return jsonResponse({ error: "Unknown file action." }, 400);
}
