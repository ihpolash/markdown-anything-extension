import { useCallback, useEffect, useRef, useState } from "react";
import {
  PENDING_CONTEXT_IMAGE_KEY,
  type PendingContextImage,
} from "../../src/shared/constants";
import type { BackgroundRequest, StreamEvent } from "../../src/shared/messages";
import { POPUP_PORT_NAME } from "../../src/shared/messages";
import type { CaptureModality, GenerateResult, UserSettings } from "../../src/shared/types";
import { SettingsForm } from "../../src/ui/SettingsForm";
import { ACCEPT_ATTR, convertFileToMarkdown } from "../../src/utils/file-to-markdown";

type PopupScreen = "main" | "settings";
type UiState = "idle" | "capturing" | "streaming" | "done" | "error";

type ModalitySnapshot = {
  markdown: string;
  uiState: UiState;
  status: string;
};

function emptySnapshot(): ModalitySnapshot {
  return { markdown: "", uiState: "idle", status: "" };
}

function emptyByModality(): Record<CaptureModality, ModalitySnapshot> {
  return {
    page: emptySnapshot(),
    image: emptySnapshot(),
    video: emptySnapshot(),
    file: emptySnapshot(),
  };
}

function snapshotFromResult(result: GenerateResult): ModalitySnapshot {
  return {
    markdown: result.markdown,
    uiState: "done",
    status: "",
  };
}

function isFullOutputStart(delta: string): boolean {
  return (
    delta.startsWith("# Frontend replication") ||
    delta.startsWith("# Image regeneration") ||
    delta.startsWith("# Video regeneration") ||
    delta.startsWith("# UI build prompt")
  );
}

function statusRowClass(uiState: UiState, busy: boolean): string {
  const parts = ["status-row"];
  if (busy) parts.push("busy");
  else if (uiState === "done") parts.push("done");
  else if (uiState === "error") parts.push("error");
  return parts.join(" ");
}

export default function App() {
  const [modality, setModality] = useState<CaptureModality>("page");
  const [byModality, setByModality] =
    useState<Record<CaptureModality, ModalitySnapshot>>(emptyByModality);
  const [hasApiKey, setHasApiKey] = useState(false);
  const [screen, setScreen] = useState<PopupScreen>("main");
  const [fileDragging, setFileDragging] = useState(false);
  const portRef = useRef<chrome.runtime.Port | null>(null);
  const streamFinishedRef = useRef(false);
  const tabIdRef = useRef<number | null>(null);
  const pendingContextRef = useRef<PendingContextImage | null>(null);
  const modalityRef = useRef<CaptureModality>(modality);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    modalityRef.current = modality;
  }, [modality]);

  const patchModality = useCallback(
    (m: CaptureModality, patch: Partial<ModalitySnapshot>) => {
      setByModality((prev) => ({ ...prev, [m]: { ...prev[m], ...patch } }));
    },
    [],
  );

  const current = byModality[modality];
  const { markdown, uiState, status } = current;

  const attachStreamPort = useCallback(
    (
      postMessage: (port: chrome.runtime.Port) => void,
      targetModality: CaptureModality,
    ): chrome.runtime.Port => {
      const port = chrome.runtime.connect({ name: POPUP_PORT_NAME });
      portRef.current = port;

      port.onDisconnect.addListener(() => {
        const activePort = portRef.current;
        portRef.current = null;
        if (streamFinishedRef.current || !activePort) return;
        setByModality((prev) => {
          const snap = prev[targetModality];
          return {
            ...prev,
            [targetModality]: {
              ...snap,
              uiState: snap.uiState === "done" ? "done" : "error",
              status:
                snap.status === "Done"
                  ? snap.status
                  : "Disconnected — leave this popup open until you see Done.",
            },
          };
        });
      });

      port.onMessage.addListener((event: StreamEvent) => {
        if (event.type === "stream_status") {
          patchModality(targetModality, { status: event.message });
          return;
        }
        if (event.type === "stream_delta") {
          setByModality((prev) => {
            const snap = prev[targetModality];
            const prevMd = snap.markdown;
            const nextMd =
              prevMd && isFullOutputStart(event.delta)
                ? event.delta
                : prevMd + event.delta;
            return {
              ...prev,
              [targetModality]: {
                ...snap,
                uiState: "streaming",
                markdown: nextMd,
              },
            };
          });
        }
        if (event.type === "stream_done") {
          streamFinishedRef.current = true;
          const doneModality = event.result.modality ?? targetModality;
          const text = event.result.markdown?.trim() ?? "";
          if (!text) {
            patchModality(doneModality, {
              uiState: "error",
              status: "Empty response from model. Try again or check Settings.",
            });
          } else {
            patchModality(doneModality, {
              markdown: text,
              uiState: "done",
              status: "Done",
            });
          }
          port.disconnect();
          portRef.current = null;
        }
        if (event.type === "stream_error") {
          streamFinishedRef.current = true;
          patchModality(targetModality, {
            uiState: "error",
            status: event.error,
          });
          port.disconnect();
          portRef.current = null;
        }
      });

      postMessage(port);
      return port;
    },
    [patchModality],
  );

  const startContextImageGenerate = useCallback(
    (pending: PendingContextImage, apiKeyReady = hasApiKey) => {
      if (!apiKeyReady) {
        setModality("image");
        patchModality("image", {
          status: "Set your OpenRouter API key in Settings",
          uiState: "error",
        });
        return;
      }

      tabIdRef.current = pending.tabId;
      setModality("image");
      patchModality("image", {
        markdown: "",
        uiState: "streaming",
        status: "Loading image…",
      });

      attachStreamPort((port) => {
        port.postMessage({
          type: "GENERATE_CONTEXT_IMAGE",
          srcUrl: pending.srcUrl,
          tabId: pending.tabId,
        } satisfies BackgroundRequest);
      }, "image");
    },
    [attachStreamPort, hasApiKey, patchModality],
  );

  useEffect(() => {
    void (async () => {
      const stored = await chrome.storage.session.get(PENDING_CONTEXT_IMAGE_KEY);
      const pending = stored[PENDING_CONTEXT_IMAGE_KEY] as
        | PendingContextImage
        | undefined;
      if (pending?.srcUrl && pending.tabId) {
        pendingContextRef.current = pending;
        await chrome.storage.session.remove(PENDING_CONTEXT_IMAGE_KEY);
      }

      const settingsRes = (await chrome.runtime.sendMessage({
        type: "GET_SETTINGS",
      } satisfies BackgroundRequest)) as { ok: boolean; data?: UserSettings };
      const apiKeySet =
        settingsRes?.ok && !!settingsRes.data?.apiKey.trim();
      setHasApiKey(!!apiKeySet);

      if (pendingContextRef.current) {
        startContextImageGenerate(pendingContextRef.current, apiKeySet);
        pendingContextRef.current = null;
        return;
      }

      const allRes = (await chrome.runtime.sendMessage({
        type: "GET_MODALITY_RESULTS",
      } satisfies BackgroundRequest)) as {
        ok: boolean;
        data?: Partial<Record<CaptureModality, GenerateResult>>;
      };
      if (allRes?.ok && allRes.data) {
        setByModality((prev) => {
          const next = { ...prev };
          for (const m of ["page", "image", "video", "file"] as CaptureModality[]) {
            const entry = allRes.data?.[m];
            if (entry?.markdown) {
              next[m] = snapshotFromResult(entry);
            }
          }
          return next;
        });
      }
    })();
  }, [startContextImageGenerate]);

  const sendBackground = useCallback(
    async <T,>(msg: BackgroundRequest): Promise<{ ok: boolean; data?: T; error?: string }> => {
      return chrome.runtime.sendMessage(msg) as Promise<{
        ok: boolean;
        data?: T;
        error?: string;
      }>;
    },
    [],
  );

  const disconnectPort = useCallback(() => {
    portRef.current?.disconnect();
    portRef.current = null;
  }, []);

  const cancel = useCallback(() => {
    const target = modalityRef.current;
    portRef.current?.postMessage({ type: "CANCEL_GENERATE" });
    disconnectPort();
    void sendBackground({ type: "CANCEL_GENERATE" });
    patchModality(target, { uiState: "idle", status: "Cancelled" });
  }, [disconnectPort, patchModality, sendBackground]);

  const generate = useCallback(async () => {
    const target = modalityRef.current;
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const tabId = tab?.id;
    if (!tabId) {
      patchModality(target, { status: "No active tab", uiState: "error" });
      return;
    }
    if (!hasApiKey) {
      patchModality(target, {
        status: "Set your OpenRouter API key in Settings",
        uiState: "error",
      });
      return;
    }

    disconnectPort();
    tabIdRef.current = tabId;
    streamFinishedRef.current = false;
    patchModality(target, {
      markdown: "",
      uiState: "streaming",
      status:
        target === "video"
          ? "Sampling frames from video…"
          : "Capturing & generating…",
    });

    attachStreamPort((port) => {
      port.postMessage({
        type: "GENERATE",
        modality: target,
        tabId,
      } satisfies BackgroundRequest);
    }, target);
  }, [attachStreamPort, disconnectPort, hasApiKey, patchModality]);

  const convertFile = useCallback(
    async (file: File) => {
      patchModality("file", {
        markdown: "",
        uiState: "streaming",
        status: `Converting ${file.name}…`,
      });
      try {
        const md = await convertFileToMarkdown(file);
        patchModality("file", { markdown: md, uiState: "done", status: "Done" });
        const result: GenerateResult = { markdown: md, modality: "file" };
        void sendBackground({ type: "SAVE_RESULT", result } satisfies BackgroundRequest);
      } catch (e) {
        patchModality("file", {
          uiState: "error",
          status: e instanceof Error ? e.message : "Conversion failed",
        });
      }
    },
    [patchModality, sendBackground],
  );

  const clearOutput = useCallback(() => {
    const target = modalityRef.current;
    patchModality(target, emptySnapshot());
    void sendBackground({
      type: "CLEAR_RESULT",
      modality: target,
    } satisfies BackgroundRequest);
  }, [patchModality, sendBackground]);

  const selectModality = useCallback(
    (m: CaptureModality) => {
      setModality(m);
    },
    [],
  );

  const copyMarkdown = useCallback(async () => {
    await navigator.clipboard.writeText(markdown);
    patchModality(modality, { status: "Copied to clipboard" });
  }, [markdown, modality, patchModality]);

  const downloadMarkdown = useCallback(() => {
    const blob = new Blob([markdown], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `markdown-anything-${modality}-${Date.now()}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }, [markdown, modality]);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setFileDragging(true);
  }, []);

  const handleDragLeave = useCallback(() => {
    setFileDragging(false);
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setFileDragging(false);
      const file = e.dataTransfer.files[0];
      if (file) void convertFile(file);
    },
    [convertFile],
  );

  const handleFilePick = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) void convertFile(file);
      e.target.value = "";
    },
    [convertFile],
  );

  const busy = uiState === "capturing" || uiState === "streaming";
  const canClear =
    !!markdown || uiState === "done" || uiState === "error" || !!status;
  const modalityHint =
    modality === "image"
      ? "Right-click any image for regeneration prompt."
      : modality === "video"
        ? "Play the video first, then Generate. Sends 6 frames — keep this popup open until Done."
        : modality === "file"
          ? "No API key needed. Converts locally in the browser."
          : null;

  if (screen === "settings") {
    return (
      <div className="app settings-screen">
        <header className="subheader">
          <button
            type="button"
            className="back-btn"
            onClick={() => setScreen("main")}
          >
            ← Back
          </button>
          <h1>Settings</h1>
        </header>
        <div className="settings-scroll">
          <SettingsForm
            compact
            onSaved={(s) => setHasApiKey(!!s.apiKey.trim())}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="app">
      <header className="header">
        <img
          src="/icon-48.png"
          className="logo"
          alt="Markdown Anything"
          width={40}
          height={40}
        />
        <div className="header-text">
          <h1>Markdown Anything</h1>
          <p className="subtitle">Page · Image · Video · File</p>
        </div>
      </header>

      {!hasApiKey && modality !== "file" && (
        <div className="banner error">
          Add your OpenRouter API key in{" "}
          <button
            type="button"
            className="banner-link"
            onClick={() => setScreen("settings")}
          >
            Settings
          </button>
        </div>
      )}

      {modalityHint && (
        <div className="banner hint">{modalityHint}</div>
      )}

      <div className="segmented glass-strong">
        {(["page", "image", "video", "file"] as CaptureModality[]).map((m) => (
          <button
            key={m}
            type="button"
            className={`tab ${modality === m ? "active" : ""}`}
            disabled={busy && modality !== "file"}
            onClick={() => selectModality(m)}
          >
            {m === "page" ? "Page" : m === "image" ? "Image" : m === "video" ? "Video" : "File"}
          </button>
        ))}
      </div>

      {modality !== "file" && (
        <div className="actions">
          <button
            type="button"
            className="primary"
            disabled={!hasApiKey && !busy}
            onClick={() => (busy ? cancel() : void generate())}
          >
            {busy
              ? "Cancel"
              : modality === "video"
                ? "Generate video prompt"
                : "Generate"}
          </button>
        </div>
      )}

      {modality === "file" && (
        <div
          className={`file-drop-zone glass-strong${fileDragging ? " dragging" : ""}${busy ? " converting" : ""}`}
          onClick={() => !busy && fileInputRef.current?.click()}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => e.key === "Enter" && !busy && fileInputRef.current?.click()}
          aria-label="Drop a file or click to browse"
        >
          <input
            type="file"
            ref={fileInputRef}
            accept={ACCEPT_ATTR}
            onChange={handleFilePick}
            style={{ display: "none" }}
          />
          {busy ? (
            <p className="file-drop-hint">Converting…</p>
          ) : (
            <>
              <p className="file-drop-icon">↑</p>
              <p className="file-drop-hint">Drop a file or click to browse</p>
              <p className="file-drop-types">PDF · DOCX · TXT · MD · CSV</p>
            </>
          )}
        </div>
      )}

      {(status || busy) && (
        <div className={statusRowClass(uiState, busy)}>
          <span className="status-dot" aria-hidden />
          <p className={`status ${uiState === "error" ? "error" : ""}`}>
            {status || (busy ? "Working…" : "")}
          </p>
        </div>
      )}

      <div key={modality} className="output-panel glass-strong">
        <div className="label">
          <span>Output</span>
          <span className="label-meta">
            {markdown ? (
              <span>{markdown.length.toLocaleString()} chars</span>
            ) : null}
            {canClear && !busy ? (
              <button
                type="button"
                className="clear-link"
                onClick={clearOutput}
              >
                Clear
              </button>
            ) : null}
          </span>
        </div>
        <div className={`output ${!markdown ? "empty" : ""}`}>
          {markdown ||
            (busy
              ? "Waiting…"
              : modality === "file"
                ? "Converted markdown will appear here."
                : "Your prompt or markdown will appear here.")}
        </div>
      </div>

      <div className="actions actions-triple">
        <button
          type="button"
          className="secondary"
          disabled={!markdown}
          onClick={() => void copyMarkdown()}
        >
          Copy
        </button>
        <button
          type="button"
          className="secondary"
          disabled={!markdown}
          onClick={downloadMarkdown}
        >
          Download
        </button>
        <button
          type="button"
          className="secondary"
          disabled={!canClear || busy}
          onClick={clearOutput}
        >
          Clear
        </button>
      </div>

      <footer className="footer">
        <button
          type="button"
          className="footer-link"
          onClick={() => setScreen("settings")}
        >
          Settings
        </button>
        <span className="footer-note">
          {modality === "file" ? "Converted locally, no data sent" : "Sent to OpenRouter with your key"}
        </span>
      </footer>
    </div>
  );
}
