import React, { useEffect, useState } from "react";
import { BookOpen, Download, Moon, Share, Sun, Wifi, WifiOff, X } from "lucide-react";

export type ThemeMode = "daylight" | "paper" | "dark";

const THEME_STORAGE_KEY = "tks_theme_mode";

export function useThemeMode() {
  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === "paper" || saved === "dark" || saved === "daylight") {
        return saved;
      }
    } catch {
      // Ignore storage errors
    }
    return "daylight";
  });

  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove("dark", "paper");
    if (theme === "dark") {
      root.classList.add("dark");
    } else if (theme === "paper") {
      root.classList.add("paper");
    }

    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute(
        "content",
        theme === "dark" ? "#0f172a" : theme === "paper" ? "#faf6ee" : "#1d4ed8",
      );
    }

    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage errors
    }
  }, [theme]);

  return { theme, setTheme };
}

export const ThemeSwitcher: React.FC<{
  theme: ThemeMode;
  onChange: (next: ThemeMode) => void;
}> = ({ theme, onChange }) => {
  const options: Array<{ id: ThemeMode; label: string; icon: React.ReactNode; title: string }> = [
    {
      id: "daylight",
      label: "Sáng",
      icon: <Sun className="h-3.5 w-3.5" />,
      title: "Chế độ ban ngày sắc nét",
    },
    {
      id: "paper",
      label: "Giấy ấm",
      icon: <BookOpen className="h-3.5 w-3.5" />,
      title: "Giấy ấm dịu mắt khi luyện đề lâu",
    },
    {
      id: "dark",
      label: "Tối",
      icon: <Moon className="h-3.5 w-3.5" />,
      title: "Chế độ ban đêm giảm chói",
    },
  ];

  return (
    <div
      className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 p-0.5"
      role="group"
      aria-label="Chọn giao diện ánh sáng"
    >
      {options.map((opt) => {
        const active = theme === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => onChange(opt.id)}
            title={opt.title}
            aria-label={opt.title}
            aria-pressed={active}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition whitespace-nowrap cursor-pointer ${
              active
                ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
            }`}
          >
            {opt.icon}
            <span className="hidden xl:inline">{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
};

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export const PWAInstallButton: React.FC = () => {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [showIosGuide, setShowIosGuide] = useState(false);

  const isIos =
    typeof navigator !== "undefined" &&
    /iphone|ipad|ipod/i.test(navigator.userAgent) &&
    !(window as unknown as { MSStream?: unknown }).MSStream;

  useEffect(() => {
    if (
      typeof window !== "undefined" &&
      (window.matchMedia("(display-mode: standalone)").matches ||
        (navigator as unknown as { standalone?: boolean }).standalone === true)
    ) {
      setIsInstalled(true);
      return;
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onAppInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, []);

  if (isInstalled) return null;
  if (!deferredPrompt && !isIos) return null;

  async function handleInstall() {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === "accepted") {
        setDeferredPrompt(null);
      }
      return;
    }
    if (isIos) {
      setShowIosGuide(true);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={handleInstall}
        className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/60 px-2.5 py-1.5 text-xs font-bold text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/60 transition whitespace-nowrap cursor-pointer"
        title="Cài ứng dụng Toán Khai Sáng về màn hình chính"
      >
        <Download className="h-3.5 w-3.5" />
        <span className="hidden md:inline">Cài App</span>
      </button>

      {showIosGuide && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Hướng dẫn cài đặt ứng dụng trên iOS"
        >
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 shadow-xl space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                Cài Toán Khai Sáng trên iPhone / iPad
              </h4>
              <button
                type="button"
                onClick={() => setShowIosGuide(false)}
                className="rounded-lg p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                aria-label="Đóng hướng dẫn"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <ol className="space-y-2 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
              <li className="flex items-start gap-2">
                <span className="font-mono font-bold text-blue-600">1.</span>
                <span>
                  Nhấn biểu tượng <strong>Chia sẻ</strong>{" "}
                  <Share className="inline h-3.5 w-3.5 text-blue-600" /> ở thanh dưới Safari.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="font-mono font-bold text-blue-600">2.</span>
                <span>
                  Chọn <strong>Thêm vào MH chính (Add to Home Screen)</strong> để mở nhanh như ứng
                  dụng và học cả khi mạng yếu.
                </span>
              </li>
            </ol>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );
  const [reconnectedNotice, setReconnectedNotice] = useState(false);

  useEffect(() => {
    const onOffline = () => {
      setIsOnline(false);
      setReconnectedNotice(false);
    };
    const onOnline = () => {
      setIsOnline(true);
      setReconnectedNotice(true);
      window.setTimeout(() => setReconnectedNotice(false), 3200);
    };
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
    };
  }, []);

  if (isOnline && !reconnectedNotice) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`border-b px-4 py-2 text-xs font-semibold flex items-center justify-center gap-2 ${
        isOnline
          ? "border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200"
          : "border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200"
      }`}
    >
      {isOnline ? (
        <>
          <Wifi className="h-3.5 w-3.5 shrink-0" />
          <span>Đã khôi phục kết nối — dữ liệu học tập đang đồng bộ tự động lên Cloud.</span>
        </>
      ) : (
        <>
          <WifiOff className="h-3.5 w-3.5 shrink-0" />
          <span>
            Đang ở chế độ ngoại tuyến (Offline) — bài luyện và dữ liệu đã lưu vẫn dùng bình thường.
          </span>
        </>
      )}
    </div>
  );
};
