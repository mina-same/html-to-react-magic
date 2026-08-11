import { uploadFile } from "./uploads";

export type LogoBox = { x: number; y: number; width: number; height: number };

/**
 * Crops the region described by a normalized (0–1) bounding box out of an
 * already-rendered canvas and uploads it as a standalone PNG. Used to pull
 * an association's logo directly out of its brochure PDF instead of asking
 * the user to upload one separately.
 */
export async function cropAndUploadLogo(
  canvas: HTMLCanvasElement,
  box: LogoBox,
): Promise<string | null> {
  try {
    const sx = Math.round(box.x * canvas.width);
    const sy = Math.round(box.y * canvas.height);
    const sw = Math.round(box.width * canvas.width);
    const sh = Math.round(box.height * canvas.height);
    if (sw < 8 || sh < 8) return null;

    const cropCanvas = document.createElement("canvas");
    cropCanvas.width = sw;
    cropCanvas.height = sh;
    const ctx = cropCanvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);

    const blob = await new Promise<Blob | null>((resolve) =>
      cropCanvas.toBlob((b) => resolve(b), "image/png"),
    );
    if (!blob) return null;

    return await uploadFile(blob, "logos/extracted");
  } catch (err) {
    console.warn("Logo crop/upload failed:", err);
    return null;
  }
}
