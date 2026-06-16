import { useCallback, useEffect, useState } from "react";
import type { BackgroundRequest } from "../shared/messages";
import {
  DEFAULT_JPEG_QUALITY,
  DEFAULT_MAX_IMAGE_WIDTH,
  DEFAULT_MAX_TOKENS,
  DEFAULT_MODEL,
  MAX_VIDEO_SECONDS,
  MIN_VIDEO_SECONDS,
} from "../shared/constants";
import { DEFAULT_SETTINGS, type UserSettings } from "../shared/types";
import "./settings-form.css";

export type SettingsFormProps = {
  /** Compact layout for the extension popup */
  compact?: boolean;
  showHint?: boolean;
  onSaved?: (settings: UserSettings) => void;
};

export function SettingsForm({
  compact = false,
  showHint = true,
  onSaved,
}: SettingsFormProps) {
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [status, setStatus] = useState("");
  const [statusKind, setStatusKind] = useState<"ok" | "err" | "">("");

  useEffect(() => {
    void chrome.runtime
      .sendMessage({ type: "GET_SETTINGS" } satisfies BackgroundRequest)
      .then((res: { ok: boolean; data?: UserSettings }) => {
        if (res?.ok && res.data) setSettings(res.data);
      });
  }, []);

  const save = useCallback(async () => {
    const res = await chrome.runtime.sendMessage({
      type: "SAVE_SETTINGS",
      settings,
    } satisfies BackgroundRequest);
    if (res?.ok) {
      setStatus("Settings saved.");
      setStatusKind("ok");
      onSaved?.(settings);
    } else {
      setStatus(res?.error ?? "Save failed");
      setStatusKind("err");
    }
  }, [onSaved, settings]);

  const testConnection = useCallback(async () => {
    setStatus("Testing…");
    setStatusKind("");
    await save();
    const res = await chrome.runtime.sendMessage({
      type: "TEST_CONNECTION",
    } satisfies BackgroundRequest);
    if (res?.ok) {
      setStatus(`Connection OK: ${res.data}`);
      setStatusKind("ok");
    } else {
      setStatus(res?.error ?? "Test failed");
      setStatusKind("err");
    }
  }, [save]);

  return (
    <div className={`settings-form ${compact ? "compact" : ""}`}>
      {showHint && (
        <p className="hint">
          API key stays in this browser only. Data is sent to{" "}
          <a href="https://openrouter.ai/" target="_blank" rel="noreferrer">
            OpenRouter
          </a>{" "}
          when you generate.{" "}
          <a
            href="https://openrouter.ai/keys"
            target="_blank"
            rel="noreferrer"
          >
            Get a key
          </a>
          {!compact && (
            <>
              . Model:{" "}
              <a
                href="https://openrouter.ai/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free"
                target="_blank"
                rel="noreferrer"
              >
                Nemotron 3 Nano Omni (free)
              </a>
            </>
          )}
          .
        </p>
      )}

      <section className="card glass-strong">
        <h2 className="card-title">API & model</h2>

        <label>
          <span>OpenRouter API key</span>
          <input
            type="password"
            value={settings.apiKey}
            onChange={(e) =>
              setSettings((s) => ({ ...s, apiKey: e.target.value }))
            }
            placeholder="sk-or-…"
            autoComplete="off"
          />
        </label>

        <label>
          <span>Model ID (read-only)</span>
          <input type="text" value={settings.model || DEFAULT_MODEL} readOnly />
        </label>
      </section>

      <section className="card glass-strong">
        <h2 className="card-title">Capture limits</h2>

        <label>
          <span>
            Max video length ({MIN_VIDEO_SECONDS}–{MAX_VIDEO_SECONDS}s)
          </span>
          <input
            type="number"
            min={MIN_VIDEO_SECONDS}
            max={MAX_VIDEO_SECONDS}
            value={settings.maxVideoSeconds}
            onChange={(e) =>
              setSettings((s) => ({
                ...s,
                maxVideoSeconds: Math.min(
                  MAX_VIDEO_SECONDS,
                  Math.max(MIN_VIDEO_SECONDS, Number(e.target.value)),
                ),
              }))
            }
          />
        </label>

        <label>
          <span>Max tokens</span>
          <input
            type="number"
            min={512}
            max={16384}
            value={settings.maxTokens}
            onChange={(e) =>
              setSettings((s) => ({
                ...s,
                maxTokens: Number(e.target.value) || DEFAULT_MAX_TOKENS,
              }))
            }
          />
        </label>

        <label>
          <span>Max image width (px)</span>
          <input
            type="number"
            min={512}
            max={4096}
            value={settings.maxImageWidth}
            onChange={(e) =>
              setSettings((s) => ({
                ...s,
                maxImageWidth: Number(e.target.value) || DEFAULT_MAX_IMAGE_WIDTH,
              }))
            }
          />
        </label>

        <label>
          <span>JPEG quality (0.1–1)</span>
          <input
            type="number"
            min={0.1}
            max={1}
            step={0.05}
            value={settings.jpegQuality}
            onChange={(e) =>
              setSettings((s) => ({
                ...s,
                jpegQuality: Number(e.target.value) || DEFAULT_JPEG_QUALITY,
              }))
            }
          />
        </label>

        <p className="note">
          Video: 8 frames captured, 6 sent to the model (up to {MAX_VIDEO_SECONDS}
          s).
        </p>
      </section>

      <section className="card glass-strong">
        <h2 className="card-title">Generation</h2>

        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={settings.reasoningEnabled}
            onChange={(e) =>
              setSettings((s) => ({
                ...s,
                reasoningEnabled: e.target.checked,
              }))
            }
          />
          <span>
            Extended reasoning for text pages only (slower; off for image/video)
          </span>
        </label>
      </section>

      <div className="row">
        <button type="button" onClick={() => void save()}>
          Save
        </button>
        <button type="button" className="secondary" onClick={() => void testConnection()}>
          Test connection
        </button>
      </div>

      {status && (
        <p
          className={`form-status ${statusKind === "ok" ? "ok" : statusKind === "err" ? "err" : ""}`}
        >
          {status}
        </p>
      )}
    </div>
  );
}
