import React, { useState } from "react";
import { Eye, EyeOff, Sigma } from "lucide-react";
import { MathRenderer } from "../modules/vinatest/MathRenderer";

interface MathSnippet {
  label: string;
  title: string;
  latex: string;
}

const MATH_SNIPPETS: MathSnippet[] = [
  { label: "a/b", title: "Phân số \\dfrac{a}{b}", latex: "$\\dfrac{a}{b}$" },
  { label: "√x", title: "Căn bậc hai \\sqrt{x}", latex: "$\\sqrt{x}$" },
  { label: "xⁿ", title: "Lũy thừa x^{n}", latex: "$x^{2}$" },
  { label: "∫", title: "Tích phân xác định", latex: "$\\int_{a}^{b} f(x)\\,dx$" },
  { label: "lim", title: "Giới hạn hàm số", latex: "$\\lim_{x \\to x_0} f(x)$" },
  { label: "vec", title: "Vectơ AB", latex: "$\\overrightarrow{AB}$" },
  { label: "{ }", title: "Hệ phương trình", latex: "$\\begin{cases} x + y = 1 \\\\ x - y = 0 \\end{cases}$" },
  { label: "log", title: "Logarit cơ số a", latex: "$\\log_{a} b$" },
  { label: "≤", title: "Nhỏ hơn hoặc bằng", latex: "$\\le$" },
  { label: "≥", title: "Lớn hơn hoặc bằng", latex: "$\\ge$" },
  { label: "≠", title: "Khác", latex: "$\\neq$" },
  { label: "∞", title: "Vô cực", latex: "$+\\infty$" },
  { label: "°", title: "Độ góc", latex: "$60^\\circ$" },
  { label: "∈ ℝ", title: "Thuộc tập số thực", latex: "$x \\in \\mathbb{R}$" },
];

export interface MathToolbarProps {
  value: string;
  onInsert: (nextValue: string) => void;
  compact?: boolean;
  previewPlaceholder?: string;
}

export const MathToolbar: React.FC<MathToolbarProps> = ({
  value,
  onInsert,
  compact = false,
  previewPlaceholder = "Nhập công thức $...$ hoặc bấm nút phía trên để xem kết quả hiển thị.",
}) => {
  const [showPreview, setShowPreview] = useState(false);

  function handleAppend(snippet: string) {
    const needsSpace = value.length > 0 && !value.endsWith(" ") && !value.endsWith("\n");
    onInsert(`${value}${needsSpace ? " " : ""}${snippet} `);
  }

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-2 py-1.5">
        <div className="flex flex-wrap items-center gap-1">
          <span className="inline-flex items-center gap-1 pr-1 text-[11px] font-bold text-slate-500 dark:text-slate-400">
            <Sigma className="h-3 w-3 text-blue-600 dark:text-blue-400" />
            {!compact && <span>Công thức:</span>}
          </span>
          {MATH_SNIPPETS.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={() => handleAppend(item.latex)}
              title={item.title}
              className="rounded border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900 px-1.5 py-0.5 text-[11px] font-mono font-semibold text-slate-700 dark:text-slate-200 hover:border-blue-400 hover:text-blue-700 dark:hover:text-blue-300 cursor-pointer"
            >
              {item.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setShowPreview((p) => !p)}
          className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/60 cursor-pointer"
        >
          {showPreview ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
          <span>{showPreview ? "Ẩn xem thử" : "Xem LaTeX"}</span>
        </button>
      </div>

      {showPreview && (
        <div className="rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50/50 dark:bg-slate-900/90 px-3 py-2 text-xs text-slate-800 dark:text-slate-100">
          {value.trim() ? (
            <MathRenderer text={value} />
          ) : (
            <span className="text-slate-400 italic">{previewPlaceholder}</span>
          )}
        </div>
      )}
    </div>
  );
};
