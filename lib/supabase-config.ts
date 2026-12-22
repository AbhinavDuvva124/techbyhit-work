// Explicit environment-isolated Supabase configuration.
// Staging fails closed on any cross-project URL. Production requires explicit opt-in flags.
const STAGING_SUPABASE_URL = "https://fbjbieargezrbcndqgym.supabase.co";

export type EmsEnvironment = "staging" | "production";

export function resolveEnvironment(env: NodeJS.ProcessEnv = process.env): EmsEnvironment {
  return env.EMS_ENVIRONMENT === "production" ? "production" : "staging";
}

export function resolveSupabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const mode = resolveEnvironment(env);
  const configured = (env.EMS_SUPABASE_URL || "").trim().replace(/\/+$/, "");

  if (mode === "staging") {
    const target = configured || STAGING_SUPABASE_URL;
    if (target !== STAGING_SUPABASE_URL) {
      throw new Error("Staging must use its dedicated Supabase project.");
    }
    return target;
  }

  // Production mode fails closed unless explicitly confirmed and HTTPS Supabase URL is set.
  if (env.EMS_PRODUCTION_CONFIRMED !== "true") {
    throw new Error("Production mode requires EMS_PRODUCTION_CONFIRMED=true.");
  }
  if (!configured || !/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(configured)) {
    throw new Error("Production requires a valid HTTPS EMS_SUPABASE_URL.");
  }
  if (configured === STAGING_SUPABASE_URL) {
    throw new Error("Production cannot point to the staging Supabase project.");
  }
  return configured;
}

export const EMS_ENV = resolveEnvironment();
export const SUPABASE_URL = resolveSupabaseUrl();
export const IS_STAGING = EMS_ENV === "staging";
export const BACKUP_BUCKET_NAME = "techbyhit-ems-private-backups";
export const ATTACHMENTS_BUCKET_NAME = "techbyhit-ems-private-files";
