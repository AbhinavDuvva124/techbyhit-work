export async function checksum(text: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, "0")).join("");
}

export async function verifiedBackup(object: R2ObjectBody) {
  const text = await object.text();
  const expected = object.customMetadata?.sha256;
  if (expected && (await checksum(text)) !== expected) throw Error("Backup checksum mismatch.");
  const data = JSON.parse(text);
  if (
    data.format !== "techbyhit-workspace-backup" ||
    (data.formatVersion !== 1 && data.formatVersion !== 2) ||
    !data.workspace ||
    !Number.isSafeInteger(data.revision) ||
    !Array.isArray(data.members) ||
    !Array.isArray(data.invitations) ||
    !Array.isArray(data.audit)
  ) {
    throw Error("Invalid backup format.");
  }
  return { text, verified: !!expected, formatVersion: data.formatVersion as 1 | 2, hasRelational: Boolean(data.relational) };
}

export function backupPayload(results: D1Result<any>[], createdAt: string, source: string, relational?: Record<string, unknown> | null) {
  const row = results[0]?.results?.[0] ?? null;
  return {
    format: "techbyhit-workspace-backup",
    formatVersion: relational ? 2 : 1,
    createdAt,
    source,
    revision: row?.revision ?? 0,
    workspace: row ? JSON.parse(row.payload) : null,
    members: results[1]?.results ?? [],
    invitations: results[2]?.results ?? [],
    audit: results[3]?.results ?? [],
    ...(relational ? { relational } : {}),
    notes:
      "Invitation metadata excludes token hashes. Audit contains up to the latest 1000 events. Excludes passwords, auth secrets, confidential PAN/IFSC fields, and raw invite tokens.",
  };
}

/** Dry-run validator for isolated disaster recovery verification before restoring into a sandbox DB. */
export async function validateRecoverySnapshot(text: string, expectedSha256?: string) {
  if (expectedSha256 && (await checksum(text)) !== expectedSha256) {
    return { ok: false, error: "SHA-256 checksum mismatch." };
  }
  const data = JSON.parse(text);
  if (data.format !== "techbyhit-workspace-backup" || !data.workspace || !Number.isSafeInteger(data.revision)) {
    return { ok: false, error: "Snapshot header or workspace state invalid." };
  }
  const employeeCount = Array.isArray(data.workspace.employees) ? data.workspace.employees.length : 0;
  const relationalCounts: Record<string, number> = {};
  if (data.relational && typeof data.relational === "object") {
    for (const [k, v] of Object.entries(data.relational)) {
      if (Array.isArray(v)) relationalCounts[k] = v.length;
    }
  }
  return {
    ok: true,
    revision: data.revision as number,
    formatVersion: data.formatVersion as number,
    employeeCount,
    memberCount: Array.isArray(data.members) ? data.members.length : 0,
    auditCount: Array.isArray(data.audit) ? data.audit.length : 0,
    relationalCounts,
  };
}

export async function createBackup(
  db: D1Database,
  bucket: R2Bucket | undefined,
  source: string,
  fetchRelational?: () => Promise<Record<string, unknown> | null>
) {
  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  let revision = 0;
  let key: string | null = null;
  let bytes = 0;
  try {
    if (!bucket) throw Error("Backup storage is unavailable.");
    const results = await db.batch([
      db.prepare("SELECT revision,payload FROM workspace_state WHERE id=1"),
      db.prepare("SELECT email,user_id,role,employee_id,active FROM workspace_members ORDER BY email"),
      db.prepare("SELECT id,email,employee_id,role,created_at,expires_at,accepted_at,accepted_user_id,revoked_at FROM workspace_invitations ORDER BY created_at DESC"),
      db.prepare("SELECT id,actor,action,time FROM workspace_audit ORDER BY time DESC LIMIT 1000"),
    ]);
    let relational: Record<string, unknown> | null = null;
    if (fetchRelational) {
      try {
        relational = await fetchRelational();
      } catch {
        relational = null;
      }
    }
    const data = backupPayload(results, createdAt, source, relational);
    revision = data.revision;
    const text = JSON.stringify(data);
    bytes = new TextEncoder().encode(text).byteLength;
    key = "workspace-backups/" + createdAt.replace(/[:.]/g, "-") + "-" + id + ".json";
    await bucket.put(key, text, {
      httpMetadata: { contentType: "application/json" },
      customMetadata: {
        revision: String(revision),
        createdAt,
        source,
        formatVersion: String(data.formatVersion),
        sha256: await checksum(text),
      },
    });
    const stored = await bucket.get(key);
    if (!stored || !(await verifiedBackup(stored)).verified) throw Error("Backup readback verification failed.");
    await db
      .prepare("INSERT INTO workspace_backups(id,created_at,source,revision,object_key,size_bytes,status) VALUES(?,?,?,?,?,?,?)")
      .bind(id, createdAt, source, revision, key, bytes, "Completed")
      .run();
    return { ok: true, id, createdAt, revision, bytes, formatVersion: data.formatVersion };
  } catch (e) {
    console.error("Backup failed", String(e));
    try {
      await db
        .prepare("INSERT OR IGNORE INTO workspace_backups(id,created_at,source,revision,object_key,size_bytes,status) VALUES(?,?,?,?,?,?,?)")
        .bind(id, createdAt, source, revision, null, 0, "Failed")
        .run();
    } catch {}
    return { ok: false, id, createdAt, revision, bytes: 0 };
  }
}
