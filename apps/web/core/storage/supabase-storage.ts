import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { getServerEnv } from "@/core/env/server";
import {
   buildChallengeImageObjectPath,
   extractManagedObjectPath,
   isChallengeImagePurpose,
   type ChallengeImagePurpose,
   type PunishmentPfpExt,
   type StorageUrlConfig,
} from "@/features/challenges/domain/punishment-pfp";
import { createLogger, logEvents } from "@/core/observability/logger";

const logger = createLogger("storage");

/** Server-side only: this client uses the service-role key, never browser credentials. */
export interface StorageConfig {
   supabaseUrl: string;
   serviceRoleKey: string;
   bucket: string;
   eventBannersFolder: string;
   punishmentPfpsFolder: string;
   feedbackAttachmentsFolder: string;
}

export function getStorageConfig(): StorageConfig {
   const env = getServerEnv();
   const required = {
      SUPABASE_URL: env.SUPABASE_URL,
      SUPABASE_SERVICE_ROLE_KEY: env.SUPABASE_SERVICE_ROLE_KEY,
      SUPABASE_STORAGE_BUCKET: env.SUPABASE_STORAGE_BUCKET,
      SUPABASE_EVENT_BANNERS_FOLDER: env.SUPABASE_EVENT_BANNERS_FOLDER,
      SUPABASE_PUNISHMENT_PFPS_FOLDER: env.SUPABASE_PUNISHMENT_PFPS_FOLDER,
   };

   for (const [name, value] of Object.entries(required)) {
      if (!value?.trim()) {
         throw new Error(`Missing required environment variable: ${name}`);
      }
   }

   const folder = (value: string, name: string) => {
      const normalized = value.trim().replace(/^\/+|\/+$/g, "");
      if (!/^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/.test(normalized)) {
         throw new Error(`Invalid storage folder: ${name}`);
      }
      return normalized;
   };
   const eventBannersFolder = folder(
      required.SUPABASE_EVENT_BANNERS_FOLDER!,
      "SUPABASE_EVENT_BANNERS_FOLDER"
   );
   const punishmentPfpsFolder = folder(
      required.SUPABASE_PUNISHMENT_PFPS_FOLDER!,
      "SUPABASE_PUNISHMENT_PFPS_FOLDER"
   );
   if (eventBannersFolder === punishmentPfpsFolder) {
      throw new Error(
         "Event banners and punishment PFPs must use different storage folders."
      );
   }

   // Optional for backwards compatibility; the canonical folder is the default.
   const feedbackAttachmentsFolder = folder(
      env.SUPABASE_FEEDBACK_ATTACHMENTS_FOLDER?.trim() ||
         "feedback-attachments",
      "SUPABASE_FEEDBACK_ATTACHMENTS_FOLDER"
   );
   if (
      feedbackAttachmentsFolder === eventBannersFolder ||
      feedbackAttachmentsFolder === punishmentPfpsFolder
   ) {
      throw new Error(
         "Feedback attachments must use a different storage folder."
      );
   }

   return {
      supabaseUrl: required.SUPABASE_URL!.trim().replace(/\/+$/, ""),
      serviceRoleKey: required.SUPABASE_SERVICE_ROLE_KEY!.trim(),
      bucket: required.SUPABASE_STORAGE_BUCKET!.trim(),
      eventBannersFolder,
      punishmentPfpsFolder,
      feedbackAttachmentsFolder,
   };
}

export function getStorageUrlConfig(
   purpose: ChallengeImagePurpose,
   config = getStorageConfig()
): StorageUrlConfig {
   if (!isChallengeImagePurpose(purpose)) {
      throw new Error("Invalid challenge image purpose.");
   }
   return {
      supabaseUrl: config.supabaseUrl,
      bucket: config.bucket,
      folder:
         purpose === "event-banner"
            ? config.eventBannersFolder
            : config.punishmentPfpsFolder,
   };
}

export function getFeedbackAttachmentsUrlConfig(
   config = getStorageConfig()
): StorageUrlConfig {
   return {
      supabaseUrl: config.supabaseUrl,
      bucket: config.bucket,
      folder: config.feedbackAttachmentsFolder,
   };
}

let cachedClient: { key: string; client: SupabaseClient } | null = null;

export function getSupabaseAdminClient(
   config = getStorageConfig()
): SupabaseClient {
   const key = `${config.supabaseUrl}|${config.serviceRoleKey}`;
   if (!cachedClient || cachedClient.key !== key) {
      cachedClient = {
         key,
         client: createClient(config.supabaseUrl, config.serviceRoleKey, {
            auth: { persistSession: false, autoRefreshToken: false },
         }),
      };
   }
   return cachedClient.client;
}

export async function uploadChallengeImage(
   file: { bytes: ArrayBuffer; contentType: string; ext: PunishmentPfpExt },
   purpose: ChallengeImagePurpose
): Promise<{ url: string; path: string }> {
   const config = getStorageConfig();
   const { folder } = getStorageUrlConfig(purpose, config);
   const path = buildChallengeImageObjectPath(
      folder,
      crypto.randomUUID(),
      file.ext
   );
   const bucket = getSupabaseAdminClient(config).storage.from(config.bucket);
   const { error } = await bucket.upload(path, file.bytes, {
      contentType: file.contentType,
      cacheControl: "31536000",
      upsert: false,
   });

   if (error) throw new Error(`Failed to upload image: ${error.message}`);
   const { data } = bucket.getPublicUrl(path);
   return { url: data.publicUrl, path };
}

function managedImagePath(
   url: string | null | undefined,
   config: StorageConfig
) {
   return (
      extractManagedObjectPath(
         url,
         getStorageUrlConfig("event-banner", config)
      ) ??
      extractManagedObjectPath(
         url,
         getStorageUrlConfig("punishment-pfp", config)
      )
   );
}

export function isManagedChallengeImageUrl(
   url: string | null | undefined
): boolean {
   try {
      return managedImagePath(url, getStorageConfig()) !== null;
   } catch {
      return false;
   }
}

/** Storage deletion only; callers must first check references in both challenge columns. */
export async function deleteManagedChallengeImage(
   url: string | null | undefined
): Promise<void> {
   try {
      const config = getStorageConfig();
      const path = managedImagePath(url, config);
      if (!path) return;
      const { error } = await getSupabaseAdminClient(config)
         .storage.from(config.bucket)
         .remove([path]);
      if (error) {
         logger.warn(logEvents.storageCleanupSkipped, {
            context: { path, reason: error.message },
         });
      }
   } catch (error) {
      logger.error(logEvents.storageCleanupSkipped, { error });
   }
}

export interface SignedStorageUpload {
   path: string;
   token: string;
   signedUrl: string;
   publicUrl: string;
}

function buildStorageObjectPath(
   folder: string,
   id: string,
   ext: string
): string {
   const cleanFolder = folder.replace(/^\/+|\/+$/g, "");
   return `${cleanFolder}/${id}.${ext}`;
}

/**
 * Issues a short-lived signed upload URL so the browser can PUT large files
 * directly to Storage, bypassing Vercel's serverless request-size ceiling.
 */
export async function createSignedStorageUpload(input: {
   folder: string;
   ext: string;
}): Promise<SignedStorageUpload> {
   const config = getStorageConfig();
   const path = buildStorageObjectPath(
      input.folder,
      crypto.randomUUID(),
      input.ext
   );
   const storage = getSupabaseAdminClient(config).storage.from(config.bucket);

   const { data, error } = await storage.createSignedUploadUrl(path, {
      upsert: false,
   });
   if (error || !data) {
      throw new Error(
         `Failed to create signed upload URL: ${error?.message ?? "unknown error"}`
      );
   }

   const { data: publicData } = storage.getPublicUrl(data.path);
   return {
      path: data.path,
      token: data.token,
      signedUrl: data.signedUrl,
      publicUrl: publicData.publicUrl,
   };
}

export function getStoragePublicUrl(
   path: string,
   config = getStorageConfig()
): string {
   const { data } = getSupabaseAdminClient(config)
      .storage.from(config.bucket)
      .getPublicUrl(path);
   return data.publicUrl;
}

export interface StorageObjectInfo {
   sizeBytes: number;
   contentType: string | null;
   /** ISO creation time reported by storage; `null` when unavailable. */
   createdAt: string | null;
}

/** Returns object metadata when it exists, otherwise `null`. */
export async function getStorageObjectInfo(
   path: string,
   config = getStorageConfig()
): Promise<StorageObjectInfo | null> {
   const { data, error } = await getSupabaseAdminClient(config)
      .storage.from(config.bucket)
      .info(path);
   if (error || !data) return null;

   return {
      sizeBytes: data.size ?? 0,
      contentType: data.contentType ?? null,
      createdAt: data.createdAt ?? null,
   };
}

/**
 * Deletes a single object. Fail-soft: storage cleanup never breaks a flow, so
 * errors are logged and reported as `false` instead of thrown. Interactive
 * callers can ignore the result; the orphan sweep counts only `true`.
 */
export async function deleteStorageObject(
   path: string,
   config = getStorageConfig()
): Promise<boolean> {
   try {
      const { error } = await getSupabaseAdminClient(config)
         .storage.from(config.bucket)
         .remove([path]);
      if (error) {
         logger.warn(logEvents.storageCleanupSkipped, {
            context: { path, reason: error.message },
         });
         return false;
      }
      return true;
   } catch (error) {
      logger.error(logEvents.storageCleanupSkipped, { error });
      return false;
   }
}

export interface ListedStorageObject {
   name: string;
   createdAt: string | null;
}

export interface StorageListWindow {
   /** Files (not sub-folders) found in this window. */
   objects: ListedStorageObject[];
   /** Raw entries read from storage, folders included. Use this for offset math. */
   entriesRead: number;
   /** True when the end of the folder was reached inside this window. */
   reachedEnd: boolean;
}

const LIST_PAGE_SIZE = 100;
const LIST_MAX_PAGES = 20;

/**
 * Lists one bounded window of `folder`, oldest first, starting at `offset`
 * and reading at most `LIST_PAGE_SIZE * LIST_MAX_PAGES` entries. Callers that
 * need to cover a large folder persist the next offset between runs.
 */
export async function listStorageObjects(
   folder: string,
   options: { offset?: number } = {},
   config = getStorageConfig()
): Promise<StorageListWindow> {
   const bucket = getSupabaseAdminClient(config).storage.from(config.bucket);
   const start = Math.max(0, Math.floor(options.offset ?? 0));
   const objects: ListedStorageObject[] = [];
   let entriesRead = 0;
   let reachedEnd = false;

   for (let page = 0; page < LIST_MAX_PAGES; page += 1) {
      const { data, error } = await bucket.list(folder, {
         limit: LIST_PAGE_SIZE,
         offset: start + entriesRead,
         sortBy: { column: "created_at", order: "asc" },
      });
      if (error) {
         throw new Error(`Failed to list storage objects: ${error.message}`);
      }
      if (!data || data.length === 0) {
         reachedEnd = true;
         break;
      }

      entriesRead += data.length;
      for (const entry of data) {
         // Folders come back without an id.
         if (!entry.id) continue;
         objects.push({
            name: entry.name,
            createdAt: entry.created_at ?? null,
         });
      }
      if (data.length < LIST_PAGE_SIZE) {
         reachedEnd = true;
         break;
      }
   }

   return { objects, entriesRead, reachedEnd };
}

/** Reads a small text object. Returns `null` when missing or unreadable. */
export async function readStorageText(
   path: string,
   config = getStorageConfig()
): Promise<string | null> {
   try {
      const { data, error } = await getSupabaseAdminClient(config)
         .storage.from(config.bucket)
         .download(path);
      if (error || !data) return null;
      return await data.text();
   } catch {
      return null;
   }
}

/** Writes (or overwrites) a small text object. Fail-soft: returns success. */
export async function writeStorageText(
   path: string,
   text: string,
   contentType: string,
   config = getStorageConfig()
): Promise<boolean> {
   try {
      const { error } = await getSupabaseAdminClient(config)
         .storage.from(config.bucket)
         .upload(path, new Blob([text], { type: contentType }), {
            contentType,
            upsert: true,
            cacheControl: "0",
         });
      if (error) {
         logger.warn(logEvents.storageCleanupSkipped, {
            context: { path, reason: error.message },
         });
         return false;
      }
      return true;
   } catch (error) {
      logger.error(logEvents.storageCleanupSkipped, { error });
      return false;
   }
}
