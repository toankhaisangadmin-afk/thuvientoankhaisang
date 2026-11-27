import React, { useState } from "react";
import { Calculator, Copy, Check, Minimize2, Maximize2, RotateCcw, X } from "lucide-react";

export type CalculatorVersion = "fx-580vnx" | "fx-991es" | "advanced" | "compact";

interface ScientificCalculatorProps {
  onClose: () => void;
  onInsertResult?: (result: string) => void;
}

export const ScientificCalculator: React.FC<ScientificCalculatorProps> = ({
  onClose,
  onInsertResult,
}) => {
  const [version, setVersion] = useState<CalculatorVersion>("fx-580vnx");
  const [expr, setExpr] = useState<string>("");
  const [result, setResult] = useState<string>("0");
  const [memory, setMemory] = useState<number>(0);
  const [isDeg, setIsDeg] = useState<boolean>(true);
  const [history, setHistory] = useState<string[]>([]);
  const [isMinimized, setIsMinimized] = useState<boolean>(false);
  const [isExpanded, setIsExpanded] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);

  function evaluateExpression() {
    try {
      if (!expr.trim()) return;
      let sanitized = expr
        .replace(/π/g, String(Math.PI))
        .replace(/e/g, String(Math.E))
        .replace(/sqrt\(/g, "Math.sqrt(")
        .replace(/sin\(/g, isDeg ? "Math.sin((Math.PI/180)*" : "Math.sin(")
        .replace(/cos\(/g, isDeg ? "Math.cos((Math.PI/180)*" : "Math.cos(")
        .replace(/tan\(/g, isDeg ? "Math.tan((Math.PI/180)*" : "Math.tan(")
        .replace(/log\(/g, "Math.log10(")
        .replace(/ln\(/g, "Math.log(")
        .replace(/abs\(/g, "Math.abs(")
        .replace(/asin\(/g, isDeg ? "(180/Math.PI)*Math.asin(" : "Math.asin(")
        .replace(/acos\(/g, isDeg ? "(180/Math.PI)*Math.acos(" : "Math.acos(")
        .replace(/atan\(/g, isDeg ? "(180/Math.PI)*Math.atan(" : "Math.atan(")
        .replace(/\^/g, "**");

      // Fix closing parenthesis if needed for deg trig wrapper
      if (isDeg && /Math\.(sin|cos|tan)\(/.test(sanitized)) {
        sanitized = sanitized.replace(/Math\.(sin|cos|tan)\(/g, (m) => `${m}(Math.PI/180)*`);
      }

      if (!/^[0-9+\-*/().\sMathsincostanloglnsqrtabsPIE*e]+$/.test(sanitized)) {
        setResult("Lỗi cú pháp");
        return;
      }

      // eslint-disable-next-line no-new-func
      const val = Function(`"use strict"; return (${sanitized})`)();
      const formatted = Number.isFinite(val) ? String(Number(val.toFixed(8))) : "Lỗi toán học";
      setResult(formatted);
      setHistory((prev) => [`${expr} = ${formatted}`, ...prev.slice(0, 9)]);
    } catch {
      setResult("Lỗi tính toán");
    }
  }

  function handleKey(val: string) {
    setExpr((prev) => prev + val);
  }

  function handleClear() {
    setExpr("");
    setResult("0");
  }

  function handleBackSpace() {
    setExpr((prev) => prev.slice(0, -1));
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(result);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
      if (onInsertResult) {
        onInsertResult(result);
      }
    } catch {
      // ignore
    }
  }

  return (
    <div
      className={`fixed z-50 rounded-2xl border border-slate-300 dark:border-slate-700 bg-slate-900 text-white shadow-2xl transition-all ${
        isExpanded ? "inset-4 md:inset-10" : "bottom-6 right-6 w-80 md:w-96"
      } ${isMinimized ? "h-14 overflow-hidden" : ""}`}
    >
      {/* Header bar / Drag handle */}
      <div className="flex items-center justify-between border-b border-slate-800 bg-slate-950 px-4 py-3 text-xs">
        <div className="flex items-center gap-2">
          <Calculator className="h-4 w-4 text-emerald-400" />
          <span className="font-extrabold font-mono text-emerald-300">
            {version === "fx-580vnx"
              ? "CASIO fx-580VN X Pro"
              : version === "fx-991es"
                ? "CASIO fx-991ES Plus"
                : version === "advanced"
                  ? "Máy tính Khoa học & Ma trận"
                  : "Máy tính Thu gọn"}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <select
            value={version}
            onChange={(e) => setVersion(e.target.value as CalculatorVersion)}
            className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-bold text-slate-200 border border-slate-700 cursor-pointer"
          >
            <option value="fx-580vnx">fx-580VN X</option>
            <option value="fx-991es">fx-991ES Plus</option>
            <option value="advanced">Nâng cao</option>
            <option value="compact">Thu gọn</option>
          </select>
          <button
            type="button"
            onClick={() => setIsMinimized((v) => !v)}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
            title={isMinimized ? "Phóng to" : "Thu gọn"}
          >
            <Minimize2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setIsExpanded((v) => !v)}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
            title={isExpanded ? "Thu nhỏ cửa sổ" : "Mở rộng toàn màn hình"}
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-slate-400 hover:bg-red-600 hover:text-white cursor-pointer"
            title="Đóng máy tính"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {!isMinimized && (
        <div className="p-4 space-y-3">
          {/* Screen */}
          <div className="rounded-xl border border-emerald-700/60 bg-emerald-950/90 p-3 font-mono space-y-1">
            <div className="flex items-center justify-between text-[10px] text-emerald-400/80">
              <span>{isDeg ? "DEG" : "RAD"}</span>
              <span>MEM: {memory}</span>
              <span>HIST: {history.length}</span>
            </div>
            <div className="min-h-[28px] text-xs text-emerald-300 break-all select-all">
              {expr || "0"}
            </div>
            <div className="flex items-center justify-between pt-1 border-t border-emerald-800/60">
              <span className="text-[10px] text-emerald-500 font-bold">=</span>
              <div className="text-right text-lg font-extrabold text-emerald-300 tracking-wider">
                {result}
              </div>
            </div>
          </div>

          {/* Quick Actions */}
          <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setIsDeg((v) => !v)}
                className="rounded bg-slate-800 px-2.5 py-1 font-bold text-slate-300 hover:bg-slate-700 cursor-pointer text-[11px]"
              >
                {isDeg ? "DEG" : "RAD"}
              </button>
              <button
                type="button"
                onClick={() => setMemory((m) => m + Number(result || 0))}
                className="rounded bg-slate-800 px-2.5 py-1 font-bold text-slate-300 hover:bg-slate-700 cursor-pointer text-[11px]"
              >
                M+
              </button>
              <button
                type="button"
                onClick={() => setExpr(String(memory))}
                className="rounded bg-slate-800 px-2.5 py-1 font-bold text-slate-300 hover:bg-slate-700 cursor-pointer text-[11px]"
              >
                MR
              </button>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1 rounded bg-blue-700 px-2.5 py-1 font-bold text-white hover:bg-blue-600 cursor-pointer text-[11px]"
              >
                {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                <span>{copied ? "Đã chép" : "Chép kết quả"}</span>
              </button>
              <button
                type="button"
                onClick={handleClear}
                className="rounded bg-red-700 px-2.5 py-1 font-bold text-white hover:bg-red-600 cursor-pointer text-[11px]"
              >
                AC
              </button>
              <button
                type="button"
                onClick={handleBackSpace}
                className="rounded bg-slate-800 px-2 py-1 font-bold text-slate-300 hover:bg-slate-700 cursor-pointer text-[11px]"
              >
                DEL
              </button>
            </div>
          </div>

          {/* Keypad */}
          <div className="grid grid-cols-5 gap-1.5 font-mono text-xs font-bold">
            {[
              "sin(", "cos(", "tan(", "sqrt(", "^",
              "asin(", "acos(", "atan(", "log(", "ln(",
              "7", "8", "9", "+", "(",
              "4", "5", "6", "-", ")",
              "1", "2", "3", "*", "/",
              "0", ".", "π", "e", "abs(",
            ].map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => handleKey(k)}
                className="rounded bg-slate-800 py-2 text-slate-200 hover:bg-slate-700 active:bg-slate-600 cursor-pointer"
              >
                {k.replace("(", "").replace("Math.", "")}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={evaluateExpression}
            className="w-full rounded-xl bg-emerald-600 py-2.5 text-xs font-extrabold text-white hover:bg-emerald-500 cursor-pointer shadow-md"
          >
            = TÍNH KẾT QUẢ (EXE)
          </button>

          {/* History Tape */}
          {history.length > 0 && (
            <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 space-y-1 text-[11px] font-mono">
              <div className="flex items-center justify-between text-slate-500 text-[10px]">
                <span>Lịch sử tính toán</span>
                <button
                  type="button"
                  onClick={() => setHistory([])}
                  className="hover:underline cursor-pointer"
                >
                  Xóa
                </button>
              </div>
              <div className="max-h-24 overflow-y-auto space-y-1">
                {history.map((item, idx) => (
                  <div
                    key={idx}
                    onClick={() => setExpr(item.split("=")[0].trim())}
                    className="cursor-pointer text-slate-400 hover:text-emerald-300 truncate"
                  >
                    • {item}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
