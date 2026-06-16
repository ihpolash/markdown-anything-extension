import { Readability } from "@mozilla/readability";
import TurndownService from "turndown";
import type { ContentRequest, ContentResponse } from "../src/shared/messages";
import type {
  ControlEntry,
  LandmarkEntry,
  NavEntry,
  PageCaptureStruct,
} from "../src/shared/page-capture-struct";
import { extractSiteVideo } from "../src/content/site-video-extract";
import {
  captureFrameAtTime,
  clearVideoCaptureCache,
  prepareVideoCapture,
} from "../src/content/site-video-frames";
import type { PageCapturePayload, PageKind } from "../src/shared/types";
import { MAX_OUTBOUND_LINKS } from "../src/shared/constants";

export default defineContentScript({
  registration: "runtime",
  main() {
    setupMessageListener();
  },
});

function setupMessageListener(): void {
  chrome.runtime.onMessage.addListener(
    (message: ContentRequest, _sender, sendResponse) => {
      (async () => {
        try {
          if (message.type === "PING") {
            sendResponse({ ok: true, data: "pong" } satisfies ContentResponse);
            return;
          }
          if (message.type === "EXTRACT_PAGE") {
            const data = extractPage();
            sendResponse({ ok: true, data } satisfies ContentResponse);
            return;
          }
          if (message.type === "CAPTURE_CONTEXT_IMAGE") {
            const dataUrl = await captureContextImage(message.srcUrl);
            sendResponse({
              ok: true,
              data: dataUrl,
            } satisfies ContentResponse<string>);
            return;
          }
          if (message.type === "EXTRACT_SITE_VIDEO") {
            const data = await extractSiteVideo({
              maxSeconds: message.maxSeconds,
              maxBytes: message.maxBytes,
            });
            sendResponse({ ok: true, data } satisfies ContentResponse);
            return;
          }
          if (message.type === "PREPARE_VIDEO_CAPTURE") {
            const data = await prepareVideoCapture(
              message.maxSeconds,
              message.minFrames,
              message.maxFrames,
            );
            sendResponse({ ok: true, data } satisfies ContentResponse);
            return;
          }
          if (message.type === "CAPTURE_VIDEO_FRAME_AT") {
            const data = await captureFrameAtTime(message.timeSec);
            sendResponse({ ok: true, data } satisfies ContentResponse<string>);
            return;
          }
          sendResponse({ ok: false, error: "Unknown message" });
        } catch (e) {
          sendResponse({
            ok: false,
            error: e instanceof Error ? e.message : String(e),
          });
        }
      })();
      return true;
    },
  );
}

function extractPage(): PageCapturePayload {
  const url = location.href;
  const title = document.title;
  const metaEl = document.querySelector('meta[name="description"]');
  const metaDescription = metaEl?.getAttribute("content") ?? "";

  const headingsOutline = Array.from(
    document.querySelectorAll("h1, h2, h3"),
  )
    .slice(0, 50)
    .map((el) => {
      const tag = el.tagName.toLowerCase();
      const text = (el.textContent ?? "").trim().slice(0, 200);
      return text ? `${tag}: ${text}` : "";
    })
    .filter(Boolean);

  const outboundLinks = Array.from(document.querySelectorAll("a[href]"))
    .slice(0, MAX_OUTBOUND_LINKS * 2)
    .map((a) => ({
      text: (a.textContent ?? "").trim().slice(0, 120),
      href: (a as HTMLAnchorElement).href,
    }))
    .filter((l) => l.href.startsWith("http"))
    .slice(0, MAX_OUTBOUND_LINKS);

  const turndown = new TurndownService({
    headingStyle: "atx",
    codeBlockStyle: "fenced",
  });

  let mainTextMarkdown = "";
  let usedFallback = false;

  try {
    const doc = cloneDocumentForReadability();
    const article = new Readability(doc).parse();
    if (article?.content) {
      mainTextMarkdown = turndown.turndown(article.content);
    }
  } catch {
    /* fall through */
  }

  if (!mainTextMarkdown.trim()) {
    usedFallback = true;
    const body = document.body;
    if (body?.innerHTML) {
      try {
        mainTextMarkdown = turndown.turndown(body.innerHTML).slice(0, 50000);
      } catch {
        mainTextMarkdown = (body.innerText ?? "").slice(0, 50000);
      }
    } else {
      mainTextMarkdown = (document.documentElement.innerText ?? "").slice(
        0,
        50000,
      );
    }
  }

  const pageKind = detectPageKind(url);
  const captureStruct = extractPageCaptureStruct();
  const uiOutline = formatUiOutline(captureStruct);

  if (pageKind === "webapp") {
    mainTextMarkdown =
      "(omitted — web app UI captured via structured landmarks/nav/controls only)";
    usedFallback = false;
  } else {
    const textLimit = 40000;
    if (mainTextMarkdown.length > textLimit) {
      mainTextMarkdown = mainTextMarkdown.slice(0, textLimit) + "\n\n[... truncated ...]";
    }
  }

  return {
    url,
    title,
    metaDescription,
    mainTextMarkdown,
    headingsOutline,
    outboundLinks,
    usedFallback,
    pageKind,
    uiOutline,
    captureStruct,
  };
}

const WEBAPP_HOST_PATTERNS = [
  "mail.google.com",
  "gmail.com",
  "notion.so",
  "docs.google.com",
  "drive.google.com",
  "github.com",
  "linkedin.com",
  "twitter.com",
  "x.com",
  "facebook.com",
  "instagram.com",
  "reddit.com",
  "slack.com",
  "figma.com",
  "linear.app",
  "outlook.live.com",
  "outlook.office.com",
];

function detectPageKind(url: string): PageKind {
  const lower = url.toLowerCase();
  if (WEBAPP_HOST_PATTERNS.some((h) => lower.includes(h))) return "webapp";
  if (
    document.querySelector(
      '[role="main"], [role="navigation"], [role="complementary"]',
    ) &&
    document.querySelectorAll("h1").length <= 1
  ) {
    return "webapp";
  }
  return "article";
}

function extractPageCaptureStruct(): PageCaptureStruct {
  const landmarks: LandmarkEntry[] = [];
  document
    .querySelectorAll(
      '[role="banner"], [role="navigation"], [role="main"], [role="complementary"], [role="search"], header, nav, aside',
    )
    .forEach((el, i) => {
      if (i >= 12) return;
      landmarks.push({
        role: el.getAttribute("role") || el.tagName.toLowerCase(),
        label:
          el.getAttribute("aria-label")?.trim() ||
          el.getAttribute("title")?.trim() ||
          "",
        preview: (el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 80),
      });
    });

  const navSeen = new Set<string>();
  const navItems: NavEntry[] = [];
  document
    .querySelectorAll(
      'nav a[href], [role="navigation"] a[href], aside a[href], [role="complementary"] a[href]',
    )
    .forEach((el) => {
      if (navItems.length >= 30) return;
      const a = el as HTMLAnchorElement;
      const text = (a.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 70);
      if (!text || navSeen.has(a.href) || a.href.includes("cleardot.gif")) return;
      navSeen.add(a.href);
      navItems.push({ text, href: a.href });
    });

  const controlSeen = new Set<string>();
  const controls: ControlEntry[] = [];
  document
    .querySelectorAll(
      'button, [role="button"], [role="tab"], input[type="search"], input[aria-label]',
    )
    .forEach((el) => {
      if (controls.length >= 35) return;
      const label =
        el.getAttribute("aria-label")?.trim() ||
        (el as HTMLButtonElement).textContent?.replace(/\s+/g, " ").trim() ||
        el.getAttribute("placeholder")?.trim() ||
        "";
      if (!label || controlSeen.has(label)) return;
      controlSeen.add(label);
      controls.push({
        tag: el.tagName.toLowerCase(),
        role: el.getAttribute("role") || "",
        label: label.slice(0, 90),
      });
    });

  const listRowSamples: string[] = [];
  document.querySelectorAll('[role="row"], .zA, tr').forEach((el, i) => {
    if (i >= 3) return;
    const text = (el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 180);
    if (text && text.length > 20) listRowSamples.push(text);
  });

  const headings = Array.from(document.querySelectorAll("h1, h2, h3"))
    .slice(0, 20)
    .map((el) => {
      const tag = el.tagName.toLowerCase();
      const text = (el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 100);
      return text ? `${tag}: ${text}` : "";
    })
    .filter(Boolean);

  return { landmarks, navItems, controls, listRowSamples, headings };
}

function formatUiOutline(struct: PageCaptureStruct): string {
  const parts: string[] = [];
  if (struct.landmarks.length) {
    parts.push(
      "Landmarks:\n" +
        struct.landmarks
          .map(
            (l) =>
              `- ${l.role}${l.label ? ` (${l.label})` : ""}: ${l.preview || "—"}`,
          )
          .join("\n"),
    );
  }
  if (struct.navItems.length) {
    parts.push(
      "Nav:\n" + struct.navItems.map((n) => `- ${n.text}`).join("\n"),
    );
  }
  return parts.join("\n\n");
}

/** Safe document clone Readability can parse (document.cloneNode is unreliable) */
function cloneDocumentForReadability(): Document {
  const doc = document.implementation.createHTMLDocument(
    document.title || "Page",
  );
  const base = document.querySelector("base[href]") as HTMLBaseElement | null;
  if (base?.href) {
    const baseEl = doc.createElement("base");
    baseEl.href = base.href;
    doc.head.appendChild(baseEl);
  }
  if (document.body) {
    doc.body.innerHTML = document.body.innerHTML;
  }
  return doc;
}

async function captureContextImage(srcUrl: string): Promise<string> {
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.src = srcUrl;

  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () =>
      reject(
        new Error(
          "Could not load image (cross-origin). Try capturing the visible tab instead.",
        ),
      );
  });

  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  ctx.drawImage(img, 0, 0);
  return canvas.toDataURL("image/jpeg", 0.85);
}
