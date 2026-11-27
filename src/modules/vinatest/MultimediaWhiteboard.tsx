import React, { useRef, useState, useEffect } from "react";
import {
  Pencil,
  Eraser,
  Square,
  Circle,
  Minus,
  ArrowRight,
  Grid,
  RotateCcw,
  Trash2,
  Download,
  Minimize2,
  Maximize2,
  X,
  Sparkles,
} from "lucide-react";

type ToolMode = "pen" | "highlighter" | "eraser" | "rect" | "circle" | "line" | "arrow" | "axes";

interface MultimediaWhiteboardProps {
  onClose: () => void;
}

export const MultimediaWhiteboard: React.FC<MultimediaWhiteboardProps> = ({ onClose }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [tool, setTool] = useState<ToolMode>("pen");
  const [color, setColor] = useState<string>("#2563eb");
  const [lineWidth, setLineWidth] = useState<number>(3);
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [isMinimized, setIsMinimized] = useState<boolean>(false);
  const [isExpanded, setIsExpanded] = useState<boolean>(false);

  const isDrawing = useRef(false);
  const startPos = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const snapshotRef = useRef<ImageData | null>(null);
  const historyRef = useRef<ImageData[]>([]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Set canvas resolution
    canvas.width = canvas.parentElement?.clientWidth || 800;
    canvas.height = 500;

    // Fill white background initially
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (showGrid) drawGridLines(ctx, canvas.width, canvas.height);
    saveHistoryState();
  }, [showGrid]);

  function drawGridLines(ctx: CanvasRenderingContext2D, w: number, h: number) {
    ctx.save();
    ctx.strokeStyle = "#f1f5f9";
    ctx.lineWidth = 1;
    const step = 30;
    for (let x = 0; x < w; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 0; y < h; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  function saveHistoryState() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    historyRef.current.push(imgData);
    if (historyRef.current.length > 20) {
      historyRef.current.shift();
    }
  }

  function handleUndo() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    if (historyRef.current.length <= 1) return;
    historyRef.current.pop(); // remove current
    const prev = historyRef.current[historyRef.current.length - 1];
    if (prev) {
      ctx.putImageData(prev, 0, 0);
    }
  }

  function handleClear() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (showGrid) drawGridLines(ctx, canvas.width, canvas.height);
    saveHistoryState();
  }

  function drawCoordinateAxes(ctx: CanvasRenderingContext2D, cx: number, cy: number) {
    ctx.save();
    ctx.strokeStyle = "#94a3b8";
    ctx.lineWidth = 1.5;
    // X axis
    ctx.beginPath();
    ctx.moveTo(20, cy);
    ctx.lineTo(ctx.canvas.width - 20, cy);
    ctx.stroke();
    // Y axis
    ctx.beginPath();
    ctx.moveTo(cx, 20);
    ctx.lineTo(cx, ctx.canvas.height - 20);
    ctx.stroke();

    // Arrows & labels
    ctx.fillStyle = "#64748b";
    ctx.font = "11px sans-serif";
    ctx.fillText("O", cx - 12, cy + 14);
    ctx.fillText("x", ctx.canvas.width - 15, cy - 8);
    ctx.fillText("y", cx + 8, 25);

    // Grid ticks
    const step = 40;
    ctx.lineWidth = 0.5;
    ctx.strokeStyle = "#e2e8f0";
    for (let x = cx + step; x < ctx.canvas.width; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 20);
      ctx.lineTo(x, ctx.canvas.height - 20);
      ctx.stroke();
    }
    for (let x = cx - step; x > 20; x -= step) {
      ctx.beginPath();
      ctx.moveTo(x, 20);
      ctx.lineTo(x, ctx.canvas.height - 20);
      ctx.stroke();
    }
    for (let y = cy + step; y < ctx.canvas.height; y += step) {
      ctx.beginPath();
      ctx.moveTo(20, y);
      ctx.lineTo(ctx.canvas.width - 20, y);
      ctx.stroke();
    }
    for (let y = cy - step; y > 20; y -= step) {
      ctx.beginPath();
      ctx.moveTo(20, y);
      ctx.lineTo(ctx.canvas.width - 20, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  function handleMouseDown(e: React.MouseEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    isDrawing.current = true;
    startPos.current = { x, y };

    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    snapshotRef.current = ctx.getImageData(0, 0, canvas.width, canvas.height);

    if (tool === "axes") {
      drawCoordinateAxes(ctx, x, y);
      isDrawing.current = false;
      saveHistoryState();
      return;
    }

    ctx.beginPath();
    ctx.moveTo(x, y);
  }

  function handleMouseMove(e: React.MouseEvent<HTMLCanvasElement>) {
    if (!isDrawing.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    if (snapshotRef.current && (tool === "rect" || tool === "circle" || tool === "line" || tool === "arrow")) {
      ctx.putImageData(snapshotRef.current, 0, 0);
      ctx.strokeStyle = color;
      ctx.lineWidth = lineWidth;
      ctx.fillStyle = "transparent";

      if (tool === "rect") {
        ctx.strokeRect(startPos.current.x, startPos.current.y, x - startPos.current.x, y - startPos.current.y);
      } else if (tool === "circle") {
        const radius = Math.sqrt((x - startPos.current.x) ** 2 + (y - startPos.current.y) ** 2);
        ctx.beginPath();
        ctx.arc(startPos.current.x, startPos.current.y, radius, 0, 2 * Math.PI);
        ctx.stroke();
      } else if (tool === "line") {
        ctx.beginPath();
        ctx.moveTo(startPos.current.x, startPos.current.y);
        ctx.lineTo(x, y);
        ctx.stroke();
      } else if (tool === "arrow") {
        drawArrow(ctx, startPos.current.x, startPos.current.y, x, y);
      }
      return;
    }

    // Freehand pen, highlighter, eraser
    ctx.strokeStyle = tool === "eraser" ? "#ffffff" : tool === "highlighter" ? color + "40" : color;
    ctx.lineWidth = tool === "highlighter" ? lineWidth * 4 : lineWidth;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineTo(x, y);
    ctx.stroke();
  }

  function drawArrow(ctx: CanvasRenderingContext2D, fromX: number, fromY: number, toX: number, toY: number) {
    const headLen = 12;
    const angle = Math.atan2(toY - fromY, toX - fromX);
    ctx.beginPath();
    ctx.moveTo(fromX, fromY);
    ctx.lineTo(toX, toY);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(toX, toY);
    ctx.lineTo(toX - headLen * Math.cos(angle - Math.PI / 6), toY - headLen * Math.sin(angle - Math.PI / 6));
    ctx.lineTo(toX - headLen * Math.cos(angle + Math.PI / 6), toY - headLen * Math.sin(angle + Math.PI / 6));
    ctx.lineTo(toX, toY);
    ctx.fillStyle = ctx.strokeStyle;
    ctx.fill();
  }

  function handleMouseUp() {
    if (!isDrawing.current) return;
    isDrawing.current = false;
    saveHistoryState();
  }

  function handleDownload() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const url = canvas.toDataURL("image/png");
    const a = document.createElement("a");
    a.href = url;
    a.download = `bang-nhap-tu-duy-${Date.now()}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }

  return (
    <div
      className={`fixed z-50 rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xl transition-all ${
        isExpanded ? "inset-4 md:inset-10" : "bottom-6 right-6 w-full max-w-2xl"
      } ${isMinimized ? "h-14 overflow-hidden" : ""}`}
    >
      {/* Header bar */}
      <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950 px-4 py-2.5 text-xs">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-blue-600" />
          <span className="font-extrabold text-slate-900 dark:text-white">
            Bảng Đa Phương Tiện &amp; Vẽ Hình Tư Duy
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setIsMinimized((v) => !v)}
            className="rounded p-1 text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Minimize2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setIsExpanded((v) => !v)}
            className="rounded p-1 text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-slate-500 hover:bg-red-600 hover:text-white cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {!isMinimized && (
        <div className="p-3 space-y-3">
          {/* Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: "pen" as ToolMode, label: "Bút viết", icon: Pencil },
                { id: "highlighter" as ToolMode, label: "Bút dạ", icon: Sparkles },
                { id: "eraser" as ToolMode, label: "Tẩy", icon: Eraser },
                { id: "line" as ToolMode, label: "Đoạn thẳng", icon: Minus },
                { id: "arrow" as ToolMode, label: "Mũi tên", icon: ArrowRight },
                { id: "rect" as ToolMode, label: "Hình chữ nhật", icon: Square },
                { id: "circle" as ToolMode, label: "Hình tròn", icon: Circle },
                { id: "axes" as ToolMode, label: "Hệ tọa độ Oxy", icon: Grid },
              ].map((item) => {
                const Icon = item.icon;
                const active = tool === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTool(item.id)}
                    className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 font-bold transition cursor-pointer ${
                      active
                        ? "bg-blue-700 text-white"
                        : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Colors & Actions */}
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1">
                {["#1e293b", "#2563eb", "#dc2626", "#16a34a", "#d97706", "#9333ea"].map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    className={`h-5 w-5 rounded-full border cursor-pointer transition ${
                      color === c ? "ring-2 ring-blue-600 scale-110" : "border-slate-300"
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
              <input
                type="range"
                min={1}
                max={12}
                value={lineWidth}
                onChange={(e) => setLineWidth(Number(e.target.value))}
                className="w-20 accent-blue-700 cursor-pointer"
                title="Độ dày nét vẽ"
              />
              <button
                type="button"
                onClick={handleUndo}
                className="rounded-lg border border-slate-300 dark:border-slate-700 p-1.5 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                title="Hoàn tác (Undo)"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={handleClear}
                className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/50 p-1.5 text-red-700 dark:text-red-300 hover:bg-red-100 cursor-pointer"
                title="Xóa trắng bảng"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={handleDownload}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 font-bold text-white hover:bg-emerald-700 cursor-pointer"
                title="Tải ảnh bảng nháp"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Lưu ảnh</span>
              </button>
            </div>
          </div>

          {/* Canvas Area */}
          <div className="relative rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-white shadow-inner cursor-crosshair">
            <canvas
              ref={canvasRef}
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onMouseUp={handleMouseUp}
              onMouseLeave={handleMouseUp}
              className="w-full touch-none"
            />
          </div>
        </div>
      )}
    </div>
  );
};
