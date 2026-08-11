import * as path from "path";
import * as fs from "fs/promises";

export const STORAGE_ROOT = process.env.STORAGE_DIR ?? path.join(process.cwd(), "storage");
export const UPLOADS_DIR = path.join(STORAGE_ROOT, "uploads");

export async function ensureUploadsFolder(folder: string): Promise<string> {
  const dir = path.join(UPLOADS_DIR, folder);
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

export function publicUploadUrl(folder: string, filename: string): string {
  return `/uploads/${folder}/${filename}`;
}
