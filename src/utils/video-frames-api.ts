export function subsampleEvenly<T>(items: T[], maxCount: number): T[] {
  if (items.length <= maxCount) return items;
  if (maxCount <= 1) return [items[0]];
  const out: T[] = [];
  for (let i = 0; i < maxCount; i++) {
    const idx = Math.round((i * (items.length - 1)) / (maxCount - 1));
    out.push(items[idx]);
  }
  return out;
}

export function estimateMultimodalBytes(parts: { dataUrl?: string }[]): number {
  let total = 0;
  for (const p of parts) {
    const url = p.dataUrl ?? "";
    const base64 = url.split(",")[1] ?? "";
    total += Math.ceil(base64.length * 3 / 4);
  }
  return total;
}
