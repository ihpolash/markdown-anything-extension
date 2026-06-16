import { STORAGE_KEYS } from "./constants";
import {
  DEFAULT_SETTINGS,
  type CaptureModality,
  type GenerateResult,
  type UserSettings,
} from "./types";

export type ResultsByModality = Partial<Record<CaptureModality, GenerateResult>>;

export async function getSettings(): Promise<UserSettings> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.settings);
  const stored = result[STORAGE_KEYS.settings] as
    | (Partial<UserSettings> & { videoMaxFps?: number })
    | undefined;
  const merged = { ...DEFAULT_SETTINGS, ...stored };
  if (
    stored?.videoMaxFps != null &&
    (stored.videoSampleFps == null || stored.videoSampleFps === undefined)
  ) {
    merged.videoSampleFps = Math.min(5, Math.max(0.5, stored.videoMaxFps));
  }
  return merged;
}

export async function saveSettings(
  partial: Partial<UserSettings>,
): Promise<UserSettings> {
  const current = await getSettings();
  const next = { ...current, ...partial };
  await chrome.storage.local.set({ [STORAGE_KEYS.settings]: next });
  return next;
}

export async function getResultsByModality(): Promise<ResultsByModality> {
  const result = await chrome.storage.local.get([
    STORAGE_KEYS.lastResultsByModality,
    STORAGE_KEYS.lastResult,
  ]);
  const stored = result[STORAGE_KEYS.lastResultsByModality] as
    | ResultsByModality
    | undefined;
  if (stored && Object.keys(stored).length > 0) {
    return stored;
  }
  const legacy = result[STORAGE_KEYS.lastResult] as GenerateResult | undefined;
  if (legacy?.modality && legacy.markdown) {
    return { [legacy.modality]: legacy };
  }
  return {};
}

export async function getLastResult(): Promise<GenerateResult | null> {
  const byModality = await getResultsByModality();
  const modalities: CaptureModality[] = ["page", "image", "video"];
  for (const m of modalities) {
    const entry = byModality[m];
    if (entry?.markdown) return entry;
  }
  return null;
}

export async function setLastResult(result: GenerateResult): Promise<void> {
  const current = await getResultsByModality();
  current[result.modality] = result;
  await chrome.storage.local.set({
    [STORAGE_KEYS.lastResultsByModality]: current,
    [STORAGE_KEYS.lastResult]: result,
  });
}

export async function clearResultForModality(
  modality: CaptureModality,
): Promise<void> {
  const current = await getResultsByModality();
  delete current[modality];
  await chrome.storage.local.set({
    [STORAGE_KEYS.lastResultsByModality]: current,
  });
  const legacy = (
    await chrome.storage.local.get(STORAGE_KEYS.lastResult)
  )[STORAGE_KEYS.lastResult] as GenerateResult | undefined;
  if (legacy?.modality === modality) {
    await chrome.storage.local.remove(STORAGE_KEYS.lastResult);
  }
}

export async function clearLastResult(): Promise<void> {
  await chrome.storage.local.remove([
    STORAGE_KEYS.lastResult,
    STORAGE_KEYS.lastResultsByModality,
  ]);
}
