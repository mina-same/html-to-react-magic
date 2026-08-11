import { apiFetch } from "./api";

/** Uploads a file to the server, returning a public URL. Replaces Supabase Storage. */
export async function uploadFile(file: File | Blob, folder?: string): Promise<string> {
  const formData = new FormData();
  formData.append("file", file, file instanceof File ? file.name : "upload");
  if (folder) formData.append("folder", folder);
  const { url } = await apiFetch<{ url: string }>("/api/uploads", {
    method: "POST",
    body: formData,
  });
  return url;
}
