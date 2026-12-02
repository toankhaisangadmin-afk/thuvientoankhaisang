import React from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { isChunkLoadError, recoverFromStaleChunk } from "../utils/lazyWithRetry";

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  isChunkError: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: "", isChunkError: false };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const chunkErr = isChunkLoadError(error);
    let readable = error.message || "Đã xảy ra lỗi không mong muốn.";
    if (chunkErr) {
      readable =
        "Hệ thống vừa có bản cập nhật mới hoặc tệp bộ nhớ đệm đã cũ. Nhấn tải lại trang để đồng bộ phiên bản mới nhất.";
    } else {
      try {
        const parsed = JSON.parse(error.message) as {
          error?: string;
          operationType?: string;
          path?: string;
        };
        if (parsed && parsed.error) {
          readable = `Lỗi dữ liệu (${parsed.operationType || "read"} ${parsed.path || ""}): ${parsed.error}`;
        }
      } catch {
        // keep original message
      }
    }
    return { hasError: true, message: readable, isChunkError: chunkErr };
  }

  handleRetry = async () => {
    if (this.state.isChunkError) {
      await recoverFromStaleChunk(true);
      return;
    }
    this.setState({ hasError: false, message: "", isChunkError: false });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="mx-auto my-8 max-w-lg rounded-2xl border border-red-200 dark:border-red-900/60 bg-white dark:bg-slate-900 p-6 text-center space-y-4">
          <div className="mx-auto grid h-12 w-12 place-items-center rounded-xl bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-400">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <div className="space-y-1">
            <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
              Không thể tải hoàn chỉnh phần nội dung này
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 break-words">
              {this.state.message}
            </p>
          </div>
          <button
            type="button"
            onClick={this.handleRetry}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-4 py-2 text-xs font-bold text-white hover:bg-blue-800 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>{this.state.isChunkError ? "Tải lại phiên bản mới" : "Thử lại"}</span>
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
