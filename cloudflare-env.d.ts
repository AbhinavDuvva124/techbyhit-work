declare namespace Cloudflare {
  interface Env {
    SUPABASE_SECRET_KEY?: string;
    EMS_BRIDGE_TOKEN?: string;
    DB?: D1Database;
    EMS_CONFIG_ENCRYPTION_KEY?: string;
    WORKSPACE_OWNER_EMAIL?: string;
    EMS_SUPABASE_PUBLISHABLE_KEY?: string;
    BUCKET?: R2Bucket;
  }
}
