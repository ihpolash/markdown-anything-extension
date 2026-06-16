import { MAX_IMAGE_PAYLOAD_BYTES } from "../shared/constants";

/** Resize a JPEG/PNG data URL to max width and quality */
export async function resizeImageDataUrl(
  dataUrl: string,
  maxWidth: number,
  quality: number,
): Promise<string> {
  if (estimateDataUrlBytes(dataUrl) > MAX_IMAGE_PAYLOAD_BYTES) {
    throw new Error(
      `Screenshot is too large (${(estimateDataUrlBytes(dataUrl) / 1024 / 1024).toFixed(1)} MB). Lower max image width in Settings.`,
    );
  }

  const img = await loadImage(dataUrl);
  const scale = img.width > maxWidth ? maxWidth / img.width : 1;
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));

  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not get canvas context");
  ctx.drawImage(img, 0, 0, w, h);
  img.close?.();

  const blob = await canvas.convertToBlob({
    type: "image/jpeg",
    quality,
  });
  const out = await blobToDataUrl(blob);
  if (
    estimateDataUrlBytes(out) > MAX_IMAGE_PAYLOAD_BYTES &&
    maxWidth > 640
  ) {
    return resizeImageDataUrl(
      out,
      Math.round(maxWidth * 0.7),
      Math.max(0.5, quality * 0.85),
    );
  }
  return out;
}

function estimateDataUrlBytes(dataUrl: string): number {
  const base64 = dataUrl.split(",")[1] ?? "";
  return Math.ceil((base64.length * 3) / 4);
}

async function loadImage(dataUrl: string): Promise<ImageBitmap> {
  const comma = dataUrl.indexOf(",");
  if (comma === -1) throw new Error("Invalid image data URL");

  const header = dataUrl.slice(0, comma);
  const base64 = dataUrl.slice(comma + 1);
  const mime = header.match(/data:([^;]+)/)?.[1] ?? "image/jpeg";

  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);

  const blob = new Blob([bytes], { type: mime });
  return createImageBitmap(blob);
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error ?? new Error("readAsDataURL failed"));
    reader.readAsDataURL(blob);
  });
}
