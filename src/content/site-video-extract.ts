import { VIDEO_FRAME_MAX_WIDTH } from "../shared/constants";
import {
  detectShortVideoPlatform,
  type ShortVideoPlatform,
  type SiteVideoExtractResult,
  type VideoFrameCaptureResult,
} from "../shared/site-video";

interface ExtractOptions {
  maxSeconds: number;
  maxBytes: number;
}

type YtFormat = {
  url?: string;
  mimeType?: string;
  contentLength?: string;
};

export async function extractSiteVideo(
  options: ExtractOptions,
): Promise<SiteVideoExtractResult> {
  const pageUrl = location.href;
  const platform = detectShortVideoPlatform(pageUrl);
  if (platform === "unknown" && !hasPlayableVideo()) {
    throw new Error(
      "Open a YouTube Short, TikTok, Instagram Reel, or Facebook Reel tab first.",
    );
  }

  const title = readMeta("og:title") || document.title || "Untitled";
  const description =
    readMeta("og:description") || readMeta("description") || "";

  const resolvedPlatform =
    platform === "unknown" ? guessPlatform(pageUrl) : platform;

  if (resolvedPlatform === "youtube") {
    return extractYouTubeVideo(options, pageUrl, title, description);
  }

  return extractFromVideoElement(options, resolvedPlatform, pageUrl, title, description);
}

async function extractYouTubeVideo(
  options: ExtractOptions,
  pageUrl: string,
  title: string,
  description: string,
): Promise<SiteVideoExtractResult> {
  const video = await waitForYouTubeVideoElement();

  const durationSec =
    Number.isFinite(video.duration) && video.duration > 0 ? video.duration : null;
  assertDuration(durationSec, options.maxSeconds);

  const src = video.currentSrc || video.src;

  if (src?.startsWith("blob:") || src?.startsWith("http")) {
    try {
      const videoDataUrl = await fetchVideoAsDataUrl(src, options.maxBytes, {
        referer: "https://www.youtube.com/",
        origin: "https://www.youtube.com",
      });
      return buildResult("youtube", pageUrl, title, description, {
        videoDataUrl,
        durationSec,
      });
    } catch {
      /* fall through to captureStream */
    }
  }

  if (video.readyState >= 2) {
    try {
      const blob = await captureVideoElementStream(video, options);
      const videoDataUrl = await blobToDataUrl(blob);
      return buildResult("youtube", pageUrl, title, description, {
        videoDataUrl,
        durationSec,
      });
    } catch {
      /* fall through to CDN */
    }
  }

  const yt = extractYouTubeStream();
  if (yt.url) {
    try {
      const videoDataUrl = await fetchVideoAsDataUrl(yt.url, options.maxBytes, {
        referer: "https://www.youtube.com/",
        origin: "https://www.youtube.com",
      });
      return buildResult("youtube", pageUrl, title, description, {
        videoDataUrl,
        durationSec: yt.durationSec ?? durationSec,
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg.includes("403")) {
        throw new Error(
          "YouTube blocked the download. Play the Short for a few seconds (unmuted is fine), then click Generate again.",
        );
      }
      throw e;
    }
  }

  throw new Error(
    "Could not read this Short. Play it once, wait until you see motion, then click Generate again.",
  );
}

async function waitForYouTubeVideoElement(): Promise<HTMLVideoElement> {
  const selectors = [
    "ytd-shorts video",
    "ytd-reel-video-renderer video",
    "#shorts-player video",
    "video.html5-main-video",
    "video",
  ];

  for (let attempt = 0; attempt < 24; attempt++) {
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el instanceof HTMLVideoElement) {
        if (el.readyState >= 2 || el.currentSrc || el.src) return el;
      }
    }
    await sleep(200);
  }

  throw new Error(
    "No YouTube player found. Open a Short and play it briefly, then retry.",
  );
}

async function captureVideoElementStream(
  video: HTMLVideoElement,
  options: ExtractOptions,
): Promise<Blob> {
  const captureStream =
    video.captureStream?.bind(video) ??
    (video as HTMLVideoElement & { mozCaptureStream?: () => MediaStream })
      .mozCaptureStream?.bind(video);

  if (!captureStream) {
    throw new Error("captureStream not supported");
  }

  if (video.paused) {
    try {
      await video.play();
    } catch {
      /* user may need to have started playback */
    }
    await sleep(400);
  }

  const duration = Math.min(
    Number.isFinite(video.duration) && video.duration > 0
      ? video.duration
      : options.maxSeconds,
    options.maxSeconds,
  );

  const stream = captureStream();
  const mimeCandidates = [
    "video/webm;codecs=vp8",
    "video/webm",
    "video/mp4",
  ];
  const mimeType =
    mimeCandidates.find((t) => MediaRecorder.isTypeSupported(t)) ?? "video/webm";

  const chunks: Blob[] = [];
  const recorder = new MediaRecorder(stream, {
    mimeType,
    videoBitsPerSecond: 600_000,
  });

  return new Promise<Blob>((resolve, reject) => {
    const stopRecording = () => {
      if (recorder.state !== "inactive") recorder.stop();
    };

    const maxMs = Math.ceil(duration * 1000) + 800;
    const timer = window.setTimeout(stopRecording, maxMs);

    recorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) chunks.push(ev.data);
    };

    recorder.onstop = () => {
      window.clearTimeout(timer);
      stream.getTracks().forEach((t) => t.stop());
      const blob = new Blob(chunks, { type: mimeType.split(";")[0] });
      if (blob.size === 0) {
        reject(new Error("Recorded empty video"));
        return;
      }
      if (blob.size > options.maxBytes) {
        reject(
          new Error(
            `Captured video is ${(blob.size / 1024 / 1024).toFixed(1)} MB (max ${(options.maxBytes / 1024 / 1024).toFixed(0)} MB).`,
          ),
        );
        return;
      }
      resolve(blob);
    };

    recorder.onerror = () => {
      window.clearTimeout(timer);
      reject(new Error("MediaRecorder failed on this Short"));
    };

    video.addEventListener("ended", stopRecording, { once: true });
    recorder.start(500);
  });
}

function buildResult(
  platform: ShortVideoPlatform,
  pageUrl: string,
  title: string,
  description: string,
  data: { videoDataUrl: string; durationSec: number | null },
): SiteVideoExtractResult {
  return {
    platform,
    pageUrl,
    title,
    description,
    durationSec: data.durationSec,
    videoDataUrl: data.videoDataUrl,
    byteSize: estimateDataUrlBytes(data.videoDataUrl),
    mimeType: mimeFromDataUrl(data.videoDataUrl),
  };
}

function hasPlayableVideo(): boolean {
  const v = document.querySelector("video");
  return !!v && (!!v.src || !!v.currentSrc);
}

function guessPlatform(url: string): ShortVideoPlatform {
  const lower = url.toLowerCase();
  if (lower.includes("youtube")) return "youtube";
  if (lower.includes("tiktok")) return "tiktok";
  if (lower.includes("instagram")) return "instagram";
  if (lower.includes("facebook") || lower.includes("fb.")) return "facebook";
  return "unknown";
}

function readMeta(name: string): string {
  const el =
    document.querySelector(`meta[property="${name}"]`) ||
    document.querySelector(`meta[name="${name}"]`);
  return el?.getAttribute("content")?.trim() ?? "";
}

function assertDuration(durationSec: number | null, maxSeconds: number): void {
  if (durationSec == null) return;
  if (durationSec > maxSeconds + 10) {
    throw new Error(
      `Video is ~${Math.round(durationSec)}s. Raise max length in Settings (up to ${maxSeconds}s).`,
    );
  }
}

function extractYouTubeStream(): { url: string | null; durationSec: number | null } {
  const pr = getYtInitialPlayerResponse();
  if (!pr) return { url: null, durationSec: null };

  const details = pr.videoDetails as { lengthSeconds?: string } | undefined;
  const durationSec = Number(details?.lengthSeconds) || null;
  const streaming = pr.streamingData as
    | { formats?: YtFormat[]; adaptiveFormats?: YtFormat[] }
    | undefined;

  const formats = [
    ...(streaming?.formats ?? []),
    ...(streaming?.adaptiveFormats ?? []),
  ].filter(
    (f) =>
      f.url &&
      (f.mimeType?.includes("video/mp4") ||
        f.mimeType?.includes("video/webm")),
  );

  formats.sort(
    (a, b) => Number(a.contentLength ?? 0) - Number(b.contentLength ?? 0),
  );

  const maxBytes = 8 * 1024 * 1024;
  const pick =
    formats.find(
      (f) =>
        Number(f.contentLength ?? 0) > 0 &&
        Number(f.contentLength) <= maxBytes,
    ) ?? formats[0];

  return { url: pick?.url ?? null, durationSec };
}

function getYtInitialPlayerResponse(): Record<string, unknown> | null {
  const w = window as Window & { ytInitialPlayerResponse?: Record<string, unknown> };
  if (w.ytInitialPlayerResponse) return w.ytInitialPlayerResponse;

  for (const script of document.scripts) {
    const text = script.textContent ?? "";
    if (!text.includes("ytInitialPlayerResponse")) continue;
    const match = text.match(/ytInitialPlayerResponse\s*=\s*(\{[\s\S]+?\});/);
    if (!match) continue;
    try {
      return JSON.parse(match[1]) as Record<string, unknown>;
    } catch {
      /* try next */
    }
  }
  return null;
}

async function extractFromVideoElement(
  options: ExtractOptions,
  platform: ShortVideoPlatform,
  pageUrl: string,
  title: string,
  description: string,
): Promise<SiteVideoExtractResult> {
  const video = document.querySelector("video");
  if (!video) {
    throw new Error("No <video> found on this page. Play the short first, then retry.");
  }

  const durationSec =
    Number.isFinite(video.duration) && video.duration > 0 ? video.duration : null;
  assertDuration(durationSec, options.maxSeconds);

  const src = video.currentSrc || video.src;
  if (!src) {
    throw new Error("Video not loaded yet. Press play once, then try again.");
  }

  const referer = location.origin + "/";
  try {
    const videoDataUrl = await fetchVideoAsDataUrl(src, options.maxBytes, {
      referer,
      origin: location.origin,
    });
    return buildResult(platform, pageUrl, title, description, {
      videoDataUrl,
      durationSec,
    });
  } catch {
    if (video.readyState >= 2 && platform === "youtube") {
      const blob = await captureVideoElementStream(video, options);
      const videoDataUrl = await blobToDataUrl(blob);
      return buildResult(platform, pageUrl, title, description, {
        videoDataUrl,
        durationSec,
      });
    }
    throw new Error(
      `Could not download video. Play it first, then retry.${src.includes("googlevideo") ? " (CDN blocked)" : ""}`,
    );
  }
}

async function fetchVideoAsDataUrl(
  url: string,
  maxBytes: number,
  headers?: { referer: string; origin: string },
): Promise<string> {
  const init: RequestInit = {
    credentials: "include",
    mode: "cors",
  };
  if (headers) {
    init.headers = {
      Referer: headers.referer,
      Origin: headers.origin,
    };
  }

  const res = await fetch(url, init);
  if (!res.ok) {
    throw new Error(`Could not download video (${res.status}). Try playing it first.`);
  }
  const blob = await res.blob();
  if (blob.size > maxBytes) {
    throw new Error(
      `Video file is ${(blob.size / 1024 / 1024).toFixed(1)} MB (max ${(maxBytes / 1024 / 1024).toFixed(0)} MB).`,
    );
  }
  return blobToDataUrl(blob);
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error ?? new Error("Failed to read video"));
    reader.readAsDataURL(blob);
  });
}

function estimateDataUrlBytes(dataUrl: string): number {
  const base64 = dataUrl.split(",")[1] ?? "";
  return Math.ceil(base64.length * 3 / 4);
}

function mimeFromDataUrl(dataUrl: string): string {
  const m = dataUrl.match(/^data:([^;,]+)/);
  return m?.[1] ?? "video/mp4";
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** Sample JPEG frames evenly across the clip (min 24 for long-form shorts/reels). */
export async function extractVideoFrames(
  maxSeconds: number,
  sampleFps: number,
  minFrames: number,
  maxFrames: number,
): Promise<VideoFrameCaptureResult> {
  const pageUrl = location.href;
  const platform = detectShortVideoPlatform(pageUrl);
  const title = readMeta("og:title") || document.title || "Untitled";
  const description =
    readMeta("og:description") || readMeta("description") || "";

  const video =
    platform === "youtube"
      ? await waitForYouTubeVideoElement()
      : document.querySelector("video");

  if (!(video instanceof HTMLVideoElement)) {
    throw new Error("No video player found. Play the short first, then retry.");
  }

  if (video.readyState < 2) {
    try {
      await video.play();
    } catch {
      /* may already be playing */
    }
    await waitForVideoReady(video, 8000);
  }

  const duration = Math.min(
    Number.isFinite(video.duration) && video.duration > 0
      ? video.duration
      : maxSeconds,
    maxSeconds,
  );

  if (duration > maxSeconds + 10) {
    throw new Error(
      `Video is ~${Math.round(duration)}s. Raise max length in Settings (up to ${maxSeconds}s) or use a shorter clip.`,
    );
  }

  const fps = Math.max(0.5, Math.min(sampleFps, 5));
  const fromFps = Math.ceil(duration * fps);
  const count = Math.min(
    maxFrames,
    Math.max(minFrames, fromFps),
  );
  const frameTimesSec: number[] = [];
  const frames: string[] = [];
  const wasPaused = video.paused;

  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0 : (duration * i) / (count - 1);
    const clamped = Math.min(t, Math.max(0, duration - 0.05));
    video.currentTime = clamped;
    await waitForSeeked(video, 4000);
    frameTimesSec.push(Math.round(clamped * 100) / 100);
    frames.push(captureVideoFrameJpeg(video));
  }

  if (wasPaused) video.pause();

  const effectiveFps =
    duration > 0 && count > 1 ? (count - 1) / duration : fps;

  return {
    platform: platform === "unknown" ? guessPlatform(pageUrl) : platform,
    pageUrl,
    title,
    description,
    durationSec: duration,
    sampleFps: Math.round(effectiveFps * 10) / 10,
    frameTimesSec,
    frames,
  };
}

async function waitForVideoReady(
  video: HTMLVideoElement,
  timeoutMs: number,
): Promise<void> {
  if (video.readyState >= 2) return;
  await new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(
      () => reject(new Error("Video did not load in time. Press play, then retry.")),
      timeoutMs,
    );
    const done = () => {
      window.clearTimeout(timer);
      resolve();
    };
    video.addEventListener("loadeddata", done, { once: true });
    video.addEventListener("canplay", done, { once: true });
  });
}

function waitForSeeked(video: HTMLVideoElement, timeoutMs: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = window.setTimeout(resolve, timeoutMs);
    const done = () => {
      window.clearTimeout(timer);
      resolve();
    };
    if (!video.seeking) {
      window.setTimeout(done, 80);
      return;
    }
    video.addEventListener("seeked", done, { once: true });
  });
}

function captureVideoFrameJpeg(video: HTMLVideoElement): string {
  const scale =
    video.videoWidth > VIDEO_FRAME_MAX_WIDTH
      ? VIDEO_FRAME_MAX_WIDTH / video.videoWidth
      : 1;
  const w = Math.max(1, Math.round(video.videoWidth * scale));
  const h = Math.max(1, Math.round(video.videoHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  ctx.drawImage(video, 0, 0, w, h);
  return canvas.toDataURL("image/jpeg", 0.82);
}
