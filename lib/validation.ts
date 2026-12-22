/** Shared strict input validation and output sanitization utilities. */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const IST_TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SAFE_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

export function isSafeId(value: unknown): value is string {
  return typeof value === "string" && SAFE_ID_RE.test(value);
}

export function isIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !ISO_DATE_RE.test(value)) return false;
  const parsed = Date.parse(value + "T00:00:00Z");
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === value;
}

export function isIsoTimestamp(value: unknown): value is string {
  if (typeof value !== "string" || value.length < 10 || value.length > 40) return false;
  return Number.isFinite(Date.parse(value));
}

export function isTimeHHMM(value: unknown): value is string {
  return typeof value === "string" && IST_TIME_RE.test(value);
}

export function isEmail(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const v = value.trim().toLowerCase();
  return v.length >= 5 && v.length <= 254 && EMAIL_RE.test(v);
}

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function isSafeHttpUrl(value: unknown): value is string {
  if (typeof value !== "string" || !value.trim()) return false;
  try {
    const u = new URL(value);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

export function isCleanString(value: unknown, min = 1, max = 500): value is string {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  return trimmed.length >= min && trimmed.length <= max;
}

export function isEnumValue<T extends string>(value: unknown, allowed: readonly T[]): value is T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value);
}

export function isFiniteNumberInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}

export function isSafeFilename(value: string, fallback = "download.bin"): string {
  const cleaned = value
    .replace(/[/\\:*?"<>|\x00-\x1f]/g, "_")
    .replace(/^\.+/, "")
    .trim()
    .slice(0, 120);
  return cleaned || fallback;
}

/** Neutralize spreadsheet formula injection characters before CSV quoting. */
export function csvCell(value: unknown): string {
  const str = String(value ?? "");
  const safe = /^[=+\-@\t\r]/.test(str) ? "'" + str : str;
  return '"' + safe.replace(/"/g, '""') + '"';
}

export function toCsv(headers: string[], rows: unknown[][]): string {
  return [headers.map(csvCell).join(","), ...rows.map((r) => r.map(csvCell).join(","))].join("\n");
}

export const ALLOWED_ATTACHMENT_MIME_TYPES = new Set<string>([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
  "text/plain",
  "text/csv",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
]);

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MiB

export function isAllowedAttachment(filename: string, mimeType: string, sizeBytes: number): boolean {
  if (!filename || filename.length > 200) return false;
  if (/\.(exe|bat|cmd|sh|js|mjs|cjs|html|htm|svg|php|py|rb|pl|msi|dll|scr|vbs)$/i.test(filename)) return false;
  if (!ALLOWED_ATTACHMENT_MIME_TYPES.has(mimeType)) return false;
  return Number.isInteger(sizeBytes) && sizeBytes > 0 && sizeBytes <= MAX_ATTACHMENT_BYTES;
}

export async function readBoundedJson(req: Request, maxBytes = 64_000): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; status: number; error: string }> {
  const contentType = req.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    return { ok: false, status: 415, error: "JSON content type required." };
  }
  const raw = await req.text();
  if (new TextEncoder().encode(raw).byteLength > maxBytes) {
    return { ok: false, status: 413, error: "Request body exceeds maximum allowed size." };
  }
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: false, status: 400, error: "Request body must be a JSON object." };
    }
    return { ok: true, data: parsed as Record<string, unknown> };
  } catch {
    return { ok: false, status: 400, error: "Invalid JSON payload." };
  }
}

/** Canonical public origin for CSRF validation and emailed setup/reset links.
 *  When EMS_PUBLIC_BASE_URL is set (recommended on Hostinger / reverse proxies),
 *  only that exact configured origin is trusted, preventing X-Forwarded-Host spoofing. */
export function publicOrigin(req: Request): string {
  const configured = (process.env.EMS_PUBLIC_BASE_URL || "").trim();
  if (configured) {
    let u: URL;
    try {
      u = new URL(configured);
    } catch {
      throw new Error("Invalid EMS_PUBLIC_BASE_URL configuration.");
    }
    if (u.protocol === "https:" || (u.protocol === "http:" && (u.hostname === "localhost" || u.hostname === "127.0.0.1"))) {
      return u.origin;
    }
    throw new Error("EMS_PUBLIC_BASE_URL must use HTTPS.");
  }
  return new URL(req.url).origin;
}

export function isSameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return false;
  try {
    return origin === publicOrigin(req);
  } catch {
    return false;
  }
}

export function validateStringArray(value: unknown, maxItems = 50, maxLen = 128): value is string[] {
  return Array.isArray(value) && value.length <= maxItems && value.every((v) => typeof v === "string" && v.trim().length > 0 && v.length <= maxLen);
}
