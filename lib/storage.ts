// Where the team's files live: an S3-compatible bucket reached with the AWS-standard variables
// (AWS_ENDPOINT_URL_S3, AWS_REGION, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY) and FILES_BUCKET: Neon Object Storage at
// first, Supabase Storage from 2026-11-06 (FILES_STORE=supabase, FILES_BUCKET=peek-files).
// The browser uploads straight to the bucket with a short presigned PUT (a 25 MB PDF does not fit through a Vercel
// function), and downloads with a short presigned GET; the app only signs. Without those variables: on this Mac in
// development, and in the tests, a local folder (.data/files, or FILES_DIR) stands in, served by /api/files/local;
// in production nothing stands in, and the page says storage is not set up yet.
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

export type Storage = {
  kind: "s3" | "local";
  /** Where the browser PUTs the bytes, and the headers it must send. */
  uploadUrl(key: string, contentType: string, fileId: string): Promise<{ url: string; headers: Record<string, string> }>;
  /** A short link to read it: inline (a PDF preview) or as a download under its name. */
  downloadUrl(key: string, name: string, contentType: string, inline: boolean, fileId: string): Promise<string>;
  /** The stored size, or null when nothing is there. */
  size(key: string): Promise<number | null>;
  remove(key: string): Promise<void>;
  /** The server's own write (a sample page's pictures copied at Approve): small files only. */
  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
};

export const BUCKET = process.env.FILES_BUCKET?.trim() || "files";
const MINUTES = 10;

function s3Configured() {
  return !!(process.env.AWS_ENDPOINT_URL_S3?.trim() && process.env.AWS_ACCESS_KEY_ID?.trim() && process.env.AWS_SECRET_ACCESS_KEY?.trim());
}

async function s3Storage(): Promise<Storage> {
  const { S3Client, PutObjectCommand, GetObjectCommand, HeadObjectCommand, DeleteObjectCommand } = await import("@aws-sdk/client-s3");
  const { getSignedUrl } = await import("@aws-sdk/s3-request-presigner");
  // Path-style addressing (Supabase Storage's S3 API, Neon's before it); endpoint, region and keys from the AWS_* variables.
  const s3 = new S3Client({ forcePathStyle: true, region: process.env.AWS_REGION?.trim() || "us-east-2" });
  const disposition = (name: string, inline: boolean) => `${inline ? "inline" : "attachment"}; filename="${name.replace(/["\\\r\n]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`;
  return {
    kind: "s3",
    async uploadUrl(key, contentType) {
      const url = await getSignedUrl(s3, new PutObjectCommand({ Bucket: BUCKET, Key: key, ContentType: contentType }), { expiresIn: MINUTES * 60 });
      return { url, headers: { "Content-Type": contentType } };
    },
    async downloadUrl(key, name, contentType, inline) {
      return getSignedUrl(s3, new GetObjectCommand({ Bucket: BUCKET, Key: key, ResponseContentDisposition: disposition(name, inline), ResponseContentType: contentType }), { expiresIn: MINUTES * 60 });
    },
    async size(key) {
      try {
        const h = await s3.send(new HeadObjectCommand({ Bucket: BUCKET, Key: key }));
        return typeof h.ContentLength === "number" ? h.ContentLength : null;
      } catch {
        return null;
      }
    },
    async remove(key) {
      await s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: key }));
    },
    async put(key, bytes, contentType) {
      await s3.send(new PutObjectCommand({ Bucket: BUCKET, Key: key, Body: bytes, ContentType: contentType }));
    },
  };
}

/** The folder files are kept in when they stay on this computer: development, the tests, and FILES_LOCAL=1. */
export function localDir() {
  return process.env.FILES_DIR?.trim() || path.join(process.cwd(), ".data", "files");
}
export const localPath = (key: string) => path.join(/*turbopackIgnore: true*/ localDir(), key.replace(/[^a-zA-Z0-9._/-]/g, "_").replace(/\.\.+/g, "_"));

function localStorage(): Storage {
  return {
    kind: "local",
    async uploadUrl(_key, contentType, fileId) {
      return { url: `/api/files/local/${fileId}`, headers: { "Content-Type": contentType } };
    },
    async downloadUrl(_key, _name, _type, inline, fileId) {
      return `/api/files/local/${fileId}${inline ? "?inline=1" : ""}`;
    },
    async size(key) {
      try {
        return (await stat(/*turbopackIgnore: true*/ localPath(key))).size;
      } catch {
        return null;
      }
    },
    async remove(key) {
      await rm(/*turbopackIgnore: true*/ localPath(key), { force: true });
    },
    async put(key, bytes) {
      await writeLocal(key, bytes);
    },
  };
}

export async function writeLocal(key: string, bytes: Uint8Array) {
  const p = localPath(key);
  await mkdir(/*turbopackIgnore: true*/ path.dirname(p), { recursive: true });
  await writeFile(/*turbopackIgnore: true*/ p, bytes);
}
export const readLocal = (key: string) => readFile(/*turbopackIgnore: true*/ localPath(key));

/** The name of the store in use, recorded on each upload: FILES_STORE ("supabase" once Files moved;
 *  "neon" before, and the default for rows stored then) when an S3 store is set up, "local" for the stand-in folder. */
export function storeName(): string {
  if (s3Configured()) return process.env.FILES_STORE?.trim() || "neon";
  return "local";
}

/** The storage in use, or null on the live app before the bucket is set up. */
export async function storage(): Promise<Storage | null> {
  // FILES_LOCAL=1 keeps files on this computer even where a bucket is set up (the Mac while the bucket refuses)
  if (process.env.FILES_LOCAL === "1") return localStorage();
  if (s3Configured()) return s3Storage();
  if (process.env.NODE_ENV !== "production" || process.env.FILES_LOCAL === "1") return localStorage();
  return null;
}

export const NOT_SET_UP = "File storage is not set up yet: the owner adds an S3-compatible bucket (Supabase Storage, for example) with its four AWS_* variables, or keeps files on this computer with FILES_LOCAL=1.";

/** The store answered, but not with the file (anything but 404): a full allowance, a refused key, an outage. The route
 *  says so in a plain line instead of "no such file". */
export class StoreRefused extends Error {
  constructor(public storeStatus: number) {
    super(
      storeStatus === 402
        ? "File storage refused (status 402): its monthly transfer allowance is used up; files come back when it resets or move elsewhere."
        : `File storage refused (status ${storeStatus}); try again later.`,
    );
  }
}

/** An error from the store or its client as a refusal, when the store answered with a status other than 404. */
export function refusalOf(err: unknown): StoreRefused | null {
  if (err instanceof StoreRefused) return err;
  const s = (err as { $metadata?: { httpStatusCode?: unknown } } | null)?.$metadata?.httpStatusCode;
  return typeof s === "number" && s >= 400 && s !== 404 ? new StoreRefused(s) : null;
}
