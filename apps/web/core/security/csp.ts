export const CSP_NONCE_HEADER = "x-nonce";

export const CSP_HEADER_ENFORCED = "Content-Security-Policy";
export const CSP_HEADER_REPORT_ONLY = "Content-Security-Policy-Report-Only";

export const LOGROCKET_SCRIPT_ORIGINS = [
   "https://cdn.logrocket.io",
   "https://cdn.logrocket.com",
   "https://cdn.lr-ingest.io",
   "https://cdn.lr-in.com",
   "https://cdn.lr-in-prod.com",
   "https://cdn.lr-ingest.com",
   "https://cdn.ingest-lr.com",
   "https://cdn.lr-intake.com",
   "https://cdn.intake-lr.com",
   "https://cdn.logr-ingest.com",
   "https://cdn.lrkt-in.com",
   "https://cdn.lgrckt-in.com",
   "https://cdn.logr-in.com",
] as const;

export const LOGROCKET_CONNECT_ORIGINS = [
   "https://*.logrocket.io",
   "https://*.lr-ingest.io",
   "https://*.logrocket.com",
   "https://*.lr-in.com",
   "https://*.lr-in-prod.com",
   "https://*.lr-ingest.com",
   "https://*.ingest-lr.com",
   "https://*.lr-intake.com",
   "https://*.intake-lr.com",
   "https://*.logr-ingest.com",
   "https://*.lrkt-in.com",
   "https://*.lgrckt-in.com",
   "https://*.logr-in.com",
] as const;

export const SUPABASE_ORIGINS = [
   "https://*.supabase.co",
   "https://*.supabase.in",
   "https://*.supabase.net",
] as const;

export const IMAGE_CDN_ORIGINS = [
   "https://cdn.discordapp.com",
   ...SUPABASE_ORIGINS,
   "https://raw.githubusercontent.com",
   "https://images.unsplash.com",
   "https://alicdn.tgclab.com",
] as const;

export interface BuildCspOptions {
   nonce: string;
   isDev?: boolean;
   includeUpgradeInsecureRequests?: boolean;
   supabaseUrl?: string;
}

/** Generates a per-request cryptographic base64 nonce for CSP script tags. */
export function generateCspNonce(): string {
   return Buffer.from(crypto.randomUUID()).toString("base64");
}

/** Returns the enforced or report-only CSP response header name. */
export function getCspHeaderName(enforce = false): string {
   return enforce ? CSP_HEADER_ENFORCED : CSP_HEADER_REPORT_ONLY;
}

function parseHttpOrigin(rawUrl?: string): string | null {
   const trimmed = rawUrl?.trim();
   if (!trimmed) {
      return null;
   }

   try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
         return null;
      }
      return parsed.origin;
   } catch {
      return null;
   }
}

function uniqueSources(
   sources: readonly (string | null | undefined)[]
): string[] {
   const seen = new Set<string>();
   const result: string[] = [];
   for (const source of sources) {
      if (!source || seen.has(source)) {
         continue;
      }
      seen.add(source);
      result.push(source);
   }
   return result;
}

/**
 * Builds the strict nonce-based Content-Security-Policy directive string.
 * Pure helper with zero framework imports (Law L7).
 */
export function buildContentSecurityPolicy({
   nonce,
   isDev = false,
   includeUpgradeInsecureRequests = false,
   supabaseUrl,
}: BuildCspOptions): string {
   const customSupabaseOrigin = parseHttpOrigin(supabaseUrl);

   const scriptSrc = uniqueSources([
      "'self'",
      `'nonce-${nonce}'`,
      ...LOGROCKET_SCRIPT_ORIGINS,
      isDev ? "'unsafe-eval'" : null,
   ]);

   const imgSrc = uniqueSources([
      "'self'",
      "blob:",
      "data:",
      ...IMAGE_CDN_ORIGINS,
      customSupabaseOrigin,
   ]);

   const connectSrc = uniqueSources([
      "'self'",
      ...LOGROCKET_CONNECT_ORIGINS,
      ...SUPABASE_ORIGINS,
      customSupabaseOrigin,
      isDev ? "ws:" : null,
      isDev ? "wss:" : null,
   ]);

   const directives = [
      "default-src 'self'",
      `script-src ${scriptSrc.join(" ")}`,
      // Radix UI primitives, Sonner, and dynamic progress/palette bars apply inline style attributes.
      "style-src 'self' 'unsafe-inline'",
      `img-src ${imgSrc.join(" ")}`,
      "font-src 'self' data:",
      `connect-src ${connectSrc.join(" ")}`,
      "media-src 'self' blob:",
      "worker-src 'self' blob:",
      "child-src 'self' blob:",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self' https://discord.com",
      "frame-ancestors 'none'",
   ];

   if (includeUpgradeInsecureRequests) {
      directives.push("upgrade-insecure-requests");
   }

   return directives.join("; ");
}
