/**
 * @tks/edu-core — Embeddable 3rd-Party Webapp SDK (Zero-Conflict iframe + postMessage bridge)
 * Allows external school portals, centers, and partner sites to embed Toán Khai Sáng modules safely.
 */

import type { EmbedWidgetConfig } from "./edu-types";

export interface EmbedMessageEvent {
  source: "toankhaisang-embed";
  type: "READY" | "CHILD_SELECTED" | "EXAM_COMPLETED" | "ATTENDANCE_CHECKIN" | "RESIZE";
  tenantId: string;
  payload?: Record<string, unknown>;
}

export function buildEmbedSnippetHtml(config: EmbedWidgetConfig, baseAppUrl: string): string {
  const cleanBase = baseAppUrl.replace(/\/+$/, "");
  const iframeSrc = `${cleanBase}/?embed=${encodeURIComponent(config.module)}&tenant=${encodeURIComponent(config.tenantId)}&token=${encodeURIComponent(config.embedToken)}`;
  return `<iframe
  id="tks-embed-${config.module}"
  src="${iframeSrc}"
  title="Toán Khai Sáng — ${config.module}"
  style="width:100%;min-height:760px;border:1px solid #e2e8f0;border-radius:16px;background:#ffffff;"
  allow="camera; microphone; fullscreen; display-capture"
  loading="lazy"
></iframe>`;
}

export function notifyParentEmbedHost(
  event: Omit<EmbedMessageEvent, "source">,
  targetOrigin?: string,
): void {
  if (typeof window === "undefined" || window.parent === window) return;
  try {
    const safeOrigin =
      targetOrigin && targetOrigin.startsWith("https://") ? targetOrigin : window.location.origin;
    window.parent.postMessage(
      {
        source: "toankhaisang-embed",
        ...event,
      } satisfies EmbedMessageEvent,
      safeOrigin,
    );
  } catch {
    // Ignore cross-origin host mismatch safely
  }
}
