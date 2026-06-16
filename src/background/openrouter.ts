import {
  API_REQUEST_TIMEOUT_MS,
  APP_TITLE,
  OPENROUTER_API_URL,
} from "../shared/constants";
import { SYSTEM_PROMPT_MEDIA } from "../shared/prompts";
import type { OpenRouterContentPart } from "../shared/types";
import type { UserSettings } from "../shared/types";

export class OpenRouterError extends Error {
  constructor(
    message: string,
    public status?: number,
  ) {
    super(message);
    this.name = "OpenRouterError";
  }
}

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string | OpenRouterContentPart[];
}

export interface CompletionOptions {
  stream?: boolean;
  signal?: AbortSignal;
  onDelta?: (text: string) => void;
  onStatus?: (message: string) => void;
  maxTokens?: number;
  systemPrompt?: string;
  /** Force off for image/video — reasoning streams with no visible output for minutes */
  disableReasoning?: boolean;
}

export interface CompletionResult {
  content: string;
  reasoning?: string;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
}

function buildHeaders(apiKey: string): HeadersInit {
  return {
    Authorization: `Bearer ${apiKey}`,
    "Content-Type": "application/json",
    "HTTP-Referer": `chrome-extension://${chrome.runtime.id}`,
    "X-OpenRouter-Title": APP_TITLE,
  };
}

export function isOpenRouterVideoBalanceError(error: unknown): boolean {
  if (!(error instanceof OpenRouterError)) return false;
  const msg = error.message.toLowerCase();
  return (
    error.status === 402 ||
    (msg.includes("video") &&
      (msg.includes("$1") ||
        msg.includes("balance") ||
        msg.includes("credit") ||
        msg.includes("payment required")))
  );
}

function formatProviderError(
  apiMsg: string,
  metadata?: { provider_name?: string; raw?: unknown },
): string {
  const provider = metadata?.provider_name
    ? ` (${metadata.provider_name})`
    : "";
  const lower = apiMsg.toLowerCase();

  if (lower.includes("provider returned error")) {
    return (
      `Model provider failed${provider}. Usually too many or large images — ` +
      "the extension sends at most 6 frames. Retry, or pick another model on openrouter.ai. " +
      `Raw: ${apiMsg}`
    );
  }
  if (lower.includes("too many images")) {
    return `${apiMsg} — Video mode uses ≤6 frames; retry after reload.`;
  }
  if (apiMsg) return `${apiMsg}${provider}`;
  return `OpenRouter provider error${provider}`;
}

function mapApiError(status: number, body: string): string {
  if (status === 401) return "Invalid OpenRouter API key. Check Settings.";
  if (status === 429)
    return "Rate limited by OpenRouter (free tier). Try again in a minute.";
  if (status === 413)
    return "Request too large. Video uses compressed frames; try again or shorten the clip.";
  if (status === 502 || status === 503) {
    return "Model provider is down or overloaded. Retry, or change model in Settings.";
  }
  try {
    const parsed = JSON.parse(body) as {
      error?: {
        message?: string;
        metadata?: { provider_name?: string; raw?: unknown };
      };
    };
    const apiMsg = parsed.error?.message ?? "";
    const meta = parsed.error?.metadata;
    if (status === 402 && apiMsg.toLowerCase().includes("video")) {
      return (
        `${apiMsg} — Add credits at https://openrouter.ai/credits if using video upload.`
      );
    }
    if (apiMsg) return formatProviderError(apiMsg, meta);
  } catch {
    /* ignore */
  }
  return `OpenRouter request failed (${status})`;
}

export function isProviderReturnedError(error: unknown): boolean {
  if (!(error instanceof OpenRouterError)) return false;
  return error.message.toLowerCase().includes("provider");
}

function messagesContainMedia(messages: ChatMessage[]): boolean {
  return messages.some((m) => {
    if (!Array.isArray(m.content)) return false;
    return m.content.some(
      (p) => p.type === "image_url" || p.type === "video_url",
    );
  });
}

function mergeAbortSignals(
  parent: AbortSignal | undefined,
  timeoutMs: number,
): AbortSignal {
  const controller = new AbortController();
  const timeout = setTimeout(() => {
    controller.abort(new Error("Request timed out. Try again or disable reasoning."));
  }, timeoutMs);

  const abort = () => {
    clearTimeout(timeout);
    controller.abort(parent?.reason);
  };

  parent?.addEventListener("abort", abort, { once: true });
  return controller.signal;
}

export async function testConnection(settings: UserSettings): Promise<string> {
  const result = await createCompletion(
    settings,
    [{ role: "user", content: "Reply with exactly: ok" }],
    { stream: false, maxTokens: 16, disableReasoning: true },
  );
  return result.content.trim() || "Connection successful.";
}

export async function createCompletion(
  settings: UserSettings,
  userMessages: ChatMessage[],
  options: CompletionOptions & { maxTokens?: number } = {},
): Promise<CompletionResult> {
  if (!settings.apiKey.trim()) {
    throw new OpenRouterError("OpenRouter API key is not set. Open Settings.");
  }

  const messages: ChatMessage[] = [
    {
      role: "system",
      content: options.systemPrompt ?? SYSTEM_PROMPT_MEDIA,
    },
    ...userMessages,
  ];

  const isMultimodal = messagesContainMedia(userMessages);
  const useReasoning =
    settings.reasoningEnabled &&
    !options.disableReasoning &&
    !isMultimodal;

  const body: Record<string, unknown> = {
    model: settings.model,
    messages,
    max_tokens: options.maxTokens ?? settings.maxTokens,
    stream: options.stream ?? false,
  };

  if (useReasoning) {
    body.reasoning = { enabled: true };
  }

  const signal = mergeAbortSignals(
    options.signal,
    API_REQUEST_TIMEOUT_MS,
  );

  let response: Response;
  try {
    response = await fetch(OPENROUTER_API_URL, {
      method: "POST",
      headers: buildHeaders(settings.apiKey),
      body: JSON.stringify(body),
      signal,
    });
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError") {
      throw new OpenRouterError(
        "Request timed out or cancelled. Image/video on the free tier can take 1–3 minutes — try again.",
      );
    }
    throw new OpenRouterError(
      e instanceof Error ? e.message : "Network error calling OpenRouter",
    );
  }

  if (!response.ok) {
    const text = await response.text();
    throw new OpenRouterError(
      mapApiError(response.status, text),
      response.status,
    );
  }

  if (options.stream) {
    return parseStreamResponse(response, options.onDelta, options.onStatus);
  }

  const json = (await response.json()) as {
    choices?: Array<{
      message?: {
        content?: string | null;
        reasoning?: string;
        reasoning_details?: unknown;
      };
    }>;
    usage?: CompletionResult["usage"];
  };

  const message = json.choices?.[0]?.message;
  const content =
    typeof message?.content === "string" ? message.content : "";
  const reasoning = extractReasoning(message);

  if (!content.trim() && reasoning) {
    return { content: reasoning, reasoning, usage: json.usage };
  }

  return { content, reasoning, usage: json.usage };
}

function extractReasoning(
  message?: {
    reasoning?: string;
    reasoning_details?: unknown;
  } | null,
): string | undefined {
  if (typeof message?.reasoning === "string" && message.reasoning) {
    return message.reasoning;
  }
  if (message?.reasoning_details) {
    return JSON.stringify(message.reasoning_details, null, 2);
  }
  return undefined;
}

async function parseStreamResponse(
  response: Response,
  onDelta?: (text: string) => void,
  onStatus?: (message: string) => void,
): Promise<CompletionResult> {
  const reader = response.body?.getReader();
  if (!reader) throw new OpenRouterError("No response body for stream");

  const decoder = new TextDecoder();
  let buffer = "";
  let content = "";
  let reasoning = "";
  let sawReasoning = false;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data: ")) continue;
      const data = trimmed.slice(6);
      if (data === "[DONE]") continue;
      try {
        const parsed = JSON.parse(data) as {
          choices?: Array<{
            delta?: {
              content?: string | null;
              reasoning?: string;
              reasoning_details?: unknown;
            };
            message?: {
              content?: string | null;
              reasoning?: string;
            };
          }>;
          error?: { message?: string };
        };

        if (parsed.error?.message) {
          throw new OpenRouterError(
            formatProviderError(
              parsed.error.message,
              (parsed.error as { metadata?: { provider_name?: string } })
                .metadata,
            ),
          );
        }

        const choice = parsed.choices?.[0];
        const delta = choice?.delta;
        const msg = choice?.message;

        if (delta?.content) {
          content += delta.content;
          onDelta?.(delta.content);
        } else if (typeof msg?.content === "string" && msg.content) {
          content += msg.content;
          onDelta?.(msg.content);
        }

        if (delta?.reasoning) {
          sawReasoning = true;
          reasoning += delta.reasoning;
          onStatus?.("Model thinking…");
        }
        if (delta?.reasoning_details) {
          sawReasoning = true;
          onStatus?.("Model thinking…");
        }
      } catch (e) {
        if (e instanceof OpenRouterError) throw e;
        /* skip malformed chunks */
      }
    }
  }

  if (!content.trim() && reasoning.trim()) {
    content = reasoning;
  }

  if (!content.trim()) {
    throw new OpenRouterError(
      sawReasoning
        ? "Model returned reasoning only with no final text. Disable “extended reasoning” in Settings for images, or retry."
        : "Empty response from OpenRouter. Check your API key and model availability.",
    );
  }

  return {
    content,
    reasoning: reasoning || undefined,
  };
}

export function buildUserMessage(
  content: string | OpenRouterContentPart[],
): ChatMessage {
  return { role: "user", content };
}
