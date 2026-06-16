/** Async base64 data URL — avoids blocking string concat on large blobs */
export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error ?? new Error("Failed to encode video"));
    reader.readAsDataURL(blob);
  });
}
