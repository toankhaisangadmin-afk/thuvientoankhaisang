import React, { useState } from "react";
import katex from "katex";
import { ImageOff } from "lucide-react";

const RSC_POINTER_FULL_RE = /^\$[0-9a-f]{1,4}$/i;
const RSC_POINTER_INLINE_RE = /(?::\s*|\s+)\$[0-9a-f]{1,4}(?=\s|$|\n)/gi;

export function isUnresolvedRscPointer(text?: string): boolean {
  if (!text) return false;
  return RSC_POINTER_FULL_RE.test(text.trim());
}

export function cleanMathAndRscText(raw?: string, fallbackText = ""): string {
  if (!raw) return fallbackText;
  const trimmed = raw.trim();
  if (!trimmed || RSC_POINTER_FULL_RE.test(trimmed)) {
    return fallbackText;
  }

  let cleaned = raw
    // Strip unresolved RSC inline hex tokens such as ": $75"
    .replace(RSC_POINTER_INLINE_RE, "")
    // Normalize double-braced LaTeX macros from AST extraction: \vec{{v_1}} -> \vec{v_1}
    .replace(/\\([a-zA-Z]+)\{\{([^{}]+)\}\}/g, "\\$1{$2}")
    // Fix minor Vietnamese spacing typo in harvested seed if present
    .replace(/\bnhnhỏ\b/g, "nhỏ")
    .trim();

  return cleaned || fallbackText;
}

interface MathSegment {
  type: "text" | "inline-math" | "display-math";
  value: string;
}

function splitLatexSegments(input: string): MathSegment[] {
  const segments: MathSegment[] = [];
  const regex = /(\$\$[\s\S]+?\$\$|\$(?:\\.|[^$\n])+?\$)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(input)) !== null) {
    if (match.index > lastIndex) {
      segments.push({
        type: "text",
        value: input.slice(lastIndex, match.index),
      });
    }

    const token = match[0];
    if (token.startsWith("$$") && token.endsWith("$$")) {
      segments.push({
        type: "display-math",
        value: token.slice(2, -2).trim(),
      });
    } else {
      segments.push({
        type: "inline-math",
        value: token.slice(1, -1).trim(),
      });
    }

    lastIndex = match.index + token.length;
  }

  if (lastIndex < input.length) {
    segments.push({
      type: "text",
      value: input.slice(lastIndex),
    });
  }

  return segments;
}

function renderBoldAndLineBreaks(text: string, keyPrefix: string): React.ReactNode[] {
  const lines = text.split("\n");
  const nodes: React.ReactNode[] = [];

  lines.forEach((line, lineIdx) => {
    const boldParts = line.split(/(\*\*[^*]+\*\*)/g);
    boldParts.forEach((part, partIdx) => {
      if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
        nodes.push(
          <strong key={`${keyPrefix}-${lineIdx}-${partIdx}`} className="font-bold text-slate-900">
            {part.slice(2, -2)}
          </strong>,
        );
      } else if (part) {
        nodes.push(
          <React.Fragment key={`${keyPrefix}-${lineIdx}-${partIdx}`}>{part}</React.Fragment>,
        );
      }
    });
    if (lineIdx < lines.length - 1) {
      nodes.push(<br key={`${keyPrefix}-br-${lineIdx}`} />);
    }
  });

  return nodes;
}

export interface MathRendererProps {
  text?: string;
  fallbackText?: string;
  className?: string;
}

export const MathRenderer: React.FC<MathRendererProps> = ({
  text,
  fallbackText = "",
  className = "",
}) => {
  const cleaned = cleanMathAndRscText(text, fallbackText);
  if (!cleaned) return null;

  const segments = splitLatexSegments(cleaned);

  return (
    <span className={className}>
      {segments.map((seg, idx) => {
        if (seg.type === "text") {
          return (
            <React.Fragment key={`t-${idx}`}>
              {renderBoldAndLineBreaks(seg.value, `t-${idx}`)}
            </React.Fragment>
          );
        }

        const isDisplay = seg.type === "display-math";
        const html = katex.renderToString(seg.value, {
          displayMode: isDisplay,
          throwOnError: false,
          strict: false,
        });

        if (isDisplay) {
          return (
            <span
              key={`m-${idx}`}
              className="block my-1.5 overflow-x-auto"
              dangerouslySetInnerHTML={{ __html: html }}
            />
          );
        }

        return (
          <span
            key={`m-${idx}`}
            className="inline-block align-middle mx-0.5"
            dangerouslySetInnerHTML={{ __html: html }}
          />
        );
      })}
    </span>
  );
};

export interface QuestionImageProps {
  src?: string;
  alt: string;
}

export const QuestionImage: React.FC<QuestionImageProps> = ({ src, alt }) => {
  const [hasError, setHasError] = useState(false);

  if (!src) return null;

  if (hasError) {
    return (
      <div className="my-2 flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
        <ImageOff className="h-4 w-4 shrink-0 text-slate-400" />
        <span>Hình vẽ minh họa từ nguồn lưu trữ ngoài hiện không khả dụng. Hãy bám sát giả thiết trong đề bài.</span>
      </div>
    );
  }

  return (
    <div className="my-2">
      <img
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        loading="lazy"
        onError={() => setHasError(true)}
        className="max-h-64 rounded-xl border border-slate-200 bg-white p-2 object-contain"
      />
    </div>
  );
};
