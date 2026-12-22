import { requireAuthedContext, restQuery, jsonResponse, readBoundedJson } from "../../../lib/supabase-rpc";
import { isUuid, isCleanString, isEnumValue } from "../../../lib/validation";

export const dynamic = "force-dynamic";

const FEATURE_STAGES = ["Idea", "Requirement", "Product Review", "Technical Review", "Development", "Testing", "Approval", "Release", "Monitoring"] as const;

export async function GET(req: Request) {
  const auth = await requireAuthedContext(req, { allowedRoles: ["Admin", "Manager", "Employee"] });
  if (!auth.ok) return auth.response;
  const [products, features, releases] = await Promise.all([
    restQuery(auth.ctx, "ems_products?order=created_at.desc&limit=100"),
    restQuery(auth.ctx, "ems_product_features?order=created_at.desc&limit=300"),
    restQuery(auth.ctx, "ems_releases?order=created_at.desc&limit=100"),
  ]);
  return jsonResponse({
    products: products.ok ? products.data : [],
    features: features.ok ? features.data : [],
    releases: releases.ok ? releases.data : [],
  });
}

export async function POST(req: Request) {
  const auth = await requireAuthedContext(req, { requireWriteOrigin: true, allowedRoles: ["Admin", "Manager"] });
  if (!auth.ok) return auth.response;
  const parsed = await readBoundedJson(req, 32_000);
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);
  const b = parsed.data;
  const action = String(b.action || "");

  if (action === "create-product") {
    if (!isCleanString(b.name, 2, 160)) return jsonResponse({ error: "Product name required." }, 400);
    const code = "PRD-" + crypto.randomUUID().slice(0, 6).toUpperCase();
    const r = await restQuery(auth.ctx, "ems_products", {
      method: "POST",
      prefer: "return=representation",
      body: { code, name: String(b.name).trim(), description: typeof b.description === "string" ? b.description.trim().slice(0, 2000) : "", owner_email: auth.ctx.email },
    });
    return r.ok ? jsonResponse({ product: r.data }, 201) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "create-feature") {
    if (!isUuid(b.productId) || !isCleanString(b.title, 2, 200)) return jsonResponse({ error: "Valid product and feature title required." }, 400);
    const r = await restQuery(auth.ctx, "ems_product_features", {
      method: "POST",
      prefer: "return=representation",
      body: {
        product_id: b.productId,
        title: String(b.title).trim(),
        stage: isEnumValue(b.stage, FEATURE_STAGES) ? b.stage : "Idea",
        priority: isEnumValue(b.priority, ["Low", "Medium", "High", "Critical"] as const) ? b.priority : "Medium",
        target_sprint: typeof b.targetSprint === "string" ? b.targetSprint.trim().slice(0, 40) : null,
        created_by: auth.ctx.email,
      },
    });
    return r.ok ? jsonResponse({ feature: r.data }, 201) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "create-release") {
    if (!isUuid(b.productId) || !isCleanString(b.versionTag, 1, 40) || !isEnumValue(b.releaseType, ["patch", "minor", "major"] as const)) {
      return jsonResponse({ error: "Product ID, version tag, and release type required." }, 400);
    }
    const r = await restQuery(auth.ctx, "ems_releases", {
      method: "POST",
      prefer: "return=representation",
      body: {
        product_id: b.productId,
        version_tag: String(b.versionTag).trim(),
        release_type: b.releaseType,
        summary: typeof b.summary === "string" ? b.summary.trim().slice(0, 2000) : "",
        status: b.releaseType === "major" ? "Pending CTO Approval" : "Draft",
        requested_by: auth.ctx.email,
      },
    });
    return r.ok ? jsonResponse({ release: r.data }, 201) : jsonResponse({ error: r.error }, r.status);
  }

  return jsonResponse({ error: "Unknown product action." }, 400);
}
