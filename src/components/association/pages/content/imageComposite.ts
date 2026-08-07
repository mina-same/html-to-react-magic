import type { LogoPosition } from "@/remotion/logoAnimations";
import { wrapText } from "./constants";

let arabicFontLoaded = false;

async function loadArabicFont() {
  if (arabicFontLoaded) return;
  try {
    const font = new FontFace(
      "Tajawal",
      "url(https://fonts.gstatic.com/s/tajawal/v9/Iura6YBj_oCad4k1l7A.woff2)",
    );
    await font.load();
    document.fonts.add(font);
    arabicFontLoaded = true;
  } catch {
    // fall back to whatever sans-serif the system has — Arabic still renders
  }
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`فشل تحميل الصورة: ${url}`));
    img.src = url;
  });
}

/** Draws `img` into the full canvas, cropping (not stretching) to cover it — like CSS `background-size: cover`. */
function drawCover(ctx: CanvasRenderingContext2D, img: HTMLImageElement, w: number, h: number) {
  const srcRatio = img.width / img.height;
  const dstRatio = w / h;
  let sx = 0,
    sy = 0,
    sw = img.width,
    sh = img.height;
  if (srcRatio > dstRatio) {
    sw = img.height * dstRatio;
    sx = (img.width - sw) / 2;
  } else {
    sh = img.width / dstRatio;
    sy = (img.height - sh) / 2;
  }
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
}

function drawLogo(
  ctx: CanvasRenderingContext2D,
  logo: HTMLImageElement,
  position: LogoPosition,
  w: number,
  h: number,
) {
  const pad = Math.round(Math.min(w, h) * 0.045);
  const maxSize = Math.round(Math.min(w, h) * 0.16);
  const ratio = logo.width / logo.height;
  let lw = maxSize;
  let lh = maxSize / ratio;
  if (lh > maxSize) {
    lh = maxSize;
    lw = maxSize * ratio;
  }

  let x = pad;
  let y = pad;
  switch (position) {
    case "topLeft":
      x = pad;
      y = pad;
      break;
    case "topRight":
      x = w - lw - pad;
      y = pad;
      break;
    case "bottomLeft":
      x = pad;
      y = h - lh - pad;
      break;
    case "bottomRight":
      x = w - lw - pad;
      y = h - lh - pad;
      break;
    case "center":
      x = (w - lw) / 2;
      y = (h - lh) / 2;
      break;
  }

  // White backing plate so the logo stays legible over busy photos.
  const platePad = 10;
  ctx.save();
  ctx.fillStyle = "rgba(255,255,255,0.88)";
  ctx.beginPath();
  ctx.roundRect(x - platePad, y - platePad, lw + platePad * 2, lh + platePad * 2, 12);
  ctx.fill();
  ctx.restore();

  ctx.drawImage(logo, x, y, lw, lh);
}

function drawHeadline(ctx: CanvasRenderingContext2D, text: string, w: number, h: number) {
  const fontSize = Math.round(h * 0.072);
  const font = `800 ${fontSize}px Tajawal, Cairo, sans-serif`;
  const lineHeight = fontSize * 1.3;
  const lines = wrapText(ctx, text, w * 0.86, font).slice(0, 3);

  const scrimHeight = lines.length * lineHeight + fontSize * 1.1;
  const grad = ctx.createLinearGradient(0, h - scrimHeight, 0, h);
  grad.addColorStop(0, "rgba(0,0,0,0)");
  grad.addColorStop(1, "rgba(0,0,0,0.72)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, h - scrimHeight, w, scrimHeight);

  ctx.font = font;
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.shadowColor = "rgba(0,0,0,0.55)";
  ctx.shadowBlur = 10;

  const startY = h - fontSize * 0.9 - (lines.length - 1) * lineHeight;
  lines.forEach((ln, i) => ctx.fillText(ln, w / 2, startY + i * lineHeight));
  ctx.shadowBlur = 0;
}

export interface CompositeImageParams {
  backgroundUrl: string;
  headline?: string;
  logoUrl?: string;
  logoPosition: LogoPosition;
  width: number;
  height: number;
}

/**
 * Bakes the association's logo and a short headline onto an AI-generated
 * background, cropped to an exact target size (e.g. Facebook's 1200x630
 * feed-post spec). Runs entirely client-side so Arabic text gets real
 * browser text shaping — no server-side font/RTL library needed.
 */
export async function compositeImage(params: CompositeImageParams): Promise<Blob> {
  const { backgroundUrl, headline, logoUrl, logoPosition, width, height } = params;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas 2d context unavailable");

  await loadArabicFont();

  const bg = await loadImage(backgroundUrl);
  drawCover(ctx, bg, width, height);

  if (logoUrl) {
    try {
      const logo = await loadImage(logoUrl);
      drawLogo(ctx, logo, logoPosition, width, height);
    } catch {
      // logo failed to load — still ship the photo + headline
    }
  }

  if (headline?.trim()) {
    drawHeadline(ctx, headline.trim(), width, height);
  }

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("تعذر تحويل الصورة"))),
      "image/png",
    );
  });
}

/** Facebook's own feed-post spec is 1200x630 (~1.91:1); story/donation stay square. */
export function compositeSizeForTab(tab: "post" | "story" | "donation"): {
  width: number;
  height: number;
} {
  return tab === "post" ? { width: 1200, height: 630 } : { width: 1024, height: 1024 };
}
