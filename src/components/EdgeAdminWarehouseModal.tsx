import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Database,
  Edit3,
  ImagePlus,
  KeyRound,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Unlock,
  Upload,
  X,
} from "lucide-react";

const LEGACY_ADMIN_SESSION_KEY = "tks_edge_admin_token";

export interface EdgeWarehouseItem {
  id: number;
  title: string;
  description?: string;
  image_url?: string;
  status?: string;
  created_at?: string;
}

interface EdgeAdminWarehouseModalProps {
  open: boolean;
  onClose: () => void;
}

export const EdgeAdminWarehouseModal: React.FC<EdgeAdminWarehouseModalProps> = ({
  open,
  onClose,
}) => {
  const [isUnlocked, setIsUnlocked] = useState<boolean>(false);
  const [tokenInput, setTokenInput] = useState("");
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [items, setItems] = useState<EdgeWarehouseItem[]>([]);
  const [cacheSource, setCacheSource] = useState<"EDGE_CACHE" | "KV_CACHE" | "D1_DATABASE" | "">("");
  const [loadingItems, setLoadingItems] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [brokenImageIds, setBrokenImageIds] = useState<Record<number, boolean>>({});
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  // Create / Edit Form
  const [editingId, setEditingId] = useState<number | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (it) =>
        it.title.toLowerCase().includes(q) ||
        (it.description || "").toLowerCase().includes(q),
    );
  }, [items, searchQuery]);

  const checkAdminSession = useCallback(async () => {
    try {
      sessionStorage.removeItem(LEGACY_ADMIN_SESSION_KEY);
    } catch {
      // ignore storage unavailability
    }
    try {
      const res = await fetch("/api/auth/session", {
        credentials: "same-origin",
      });
      if (!res.ok) return;
      const json = (await res.json()) as { authenticated?: boolean };
      setIsUnlocked(Boolean(json.authenticated));
    } catch {
      setIsUnlocked(false);
    }
  }, []);

  const loadItems = useCallback(async () => {
    setLoadingItems(true);
    try {
      const res = await fetch("/api/items", { credentials: "same-origin" });
      if (!res.ok) throw new Error("Không tải được danh sách tài nguyên D1.");
      const json = (await res.json()) as {
        source?: "EDGE_CACHE" | "KV_CACHE" | "D1_DATABASE";
        data?: EdgeWarehouseItem[];
      };
      setCacheSource(json.source || "D1_DATABASE");
      setItems(Array.isArray(json.data) ? json.data : []);
      setBrokenImageIds({});
    } catch {
      setItems([]);
      setCacheSource("");
    } finally {
      setLoadingItems(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      void checkAdminSession();
      void loadItems();
    }
  }, [open, checkAdminSession, loadItems]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleVerifyAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = tokenInput.trim();
    if (!clean) {
      setAuthError("Vui lòng nhập ADMIN_TOKEN.");
      return;
    }
    setAuthLoading(true);
    setAuthError(null);
    try {
      const res = await fetch("/api/auth/verify", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          Authorization: `Bearer ${clean}`,
        },
      });
      const json = (await res.json()) as { success?: boolean; error?: string };
      if (!res.ok || !json.success) {
        setAuthError(json.error || "Sai Admin Token.");
        return;
      }
      setIsUnlocked(true);
      setTokenInput("");
      setActionMsg(
        "Đã xác thực Quản trị (HttpOnly Session). Đã mở khóa Thêm / Sửa / Xóa & Upload ảnh R2.",
      );
    } catch {
      setAuthError("Không thể kết nối máy chủ xác thực.");
    } finally {
      setAuthLoading(false);
    }
  };

  const handleAdminLogout = async () => {
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "same-origin",
      });
    } catch {
      // ignore network errors on logout
    }
    setIsUnlocked(false);
    setEditingId(null);
    setActionMsg("Đã khóa quyền Quản trị (Admin).");
  };

  const uploadFileToR2 = async (file: File) => {
    if (!file || !isUnlocked) return;
    setUploadingImage(true);
    setActionMsg(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/upload", {
        method: "POST",
        credentials: "same-origin",
        body: formData,
      });
      const json = (await res.json()) as { success?: boolean; url?: string; error?: string };
      if (!res.ok || !json.url) {
        if (res.status === 401) {
          setIsUnlocked(false);
        }
        throw new Error(json.error || "Upload ảnh lên R2 thất bại.");
      }
      setImageUrl(json.url);
      setActionMsg(`Đã upload ảnh lên Cloudflare R2: ${json.url}`);
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : "Lỗi upload R2.");
    } finally {
      setUploadingImage(false);
    }
  };

  const handleUploadImageR2 = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      await uploadFileToR2(file);
    }
    e.target.value = "";
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !isUnlocked) return;
    setSubmitting(true);
    setActionMsg(null);
    try {
      const isEdit = editingId !== null;
      const endpoint = isEdit ? `/api/items?id=${editingId}` : "/api/items";
      const res = await fetch(endpoint, {
        method: isEdit ? "PUT" : "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim(),
          image_url: imageUrl.trim(),
        }),
      });
      const json = (await res.json()) as { success?: boolean; error?: string };
      if (!res.ok || !json.success) {
        if (res.status === 401) {
          setIsUnlocked(false);
        }
        throw new Error(json.error || "Không thể lưu dữ liệu lên D1.");
      }
      setTitle("");
      setDescription("");
      setImageUrl("");
      setEditingId(null);
      setActionMsg(
        isEdit
          ? "Đã cập nhật bản ghi D1 và làm mới Edge + KV Cache."
          : "Đã thêm bản ghi mới vào D1 và làm mới Edge + KV Cache.",
      );
      await loadItems();
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : "Lỗi thao tác D1.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteItem = async (id: number) => {
    if (!isUnlocked) return;
    setActionMsg(null);
    try {
      const res = await fetch(`/api/items?id=${id}`, {
        method: "DELETE",
        credentials: "same-origin",
      });
      const json = (await res.json()) as { success?: boolean; error?: string };
      if (!res.ok || !json.success) {
        if (res.status === 401) {
          setIsUnlocked(false);
        }
        throw new Error(json.error || "Không thể xóa bản ghi.");
      }
      setConfirmDeleteId(null);
      setActionMsg(`Đã xóa bản ghi #${id} và xóa cache Edge + KV.`);
      await loadItems();
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : "Lỗi xóa bản ghi.");
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Quản trị (Admin) - Kho D1 & R2"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-3xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl">
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 px-6 py-4 backdrop-blur-xs">
          <div className="flex items-center gap-2.5">
            <div
              className={`flex h-9 w-9 items-center justify-center rounded-xl ${
                isUnlocked
                  ? "bg-emerald-600 text-white"
                  : "bg-slate-900 dark:bg-blue-700 text-white"
              }`}
            >
              {isUnlocked ? <Unlock className="h-4.5 w-4.5" /> : <Lock className="h-4.5 w-4.5" />}
            </div>
            <div>
              <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
                Quản trị (Admin) · D1 & R2 Edge
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {isUnlocked
                  ? "Đã mở khóa quyền Thêm / Sửa / Xóa D1 & Upload ảnh Cloudflare R2"
                  : "Xác thực ADMIN_TOKEN để mở khóa thao tác quản trị"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isUnlocked && (
              <button
                type="button"
                onClick={handleAdminLogout}
                className="inline-flex items-center gap-1 rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/40 px-3 py-1.5 text-xs font-bold text-red-700 dark:text-red-300 hover:bg-red-100 cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Khóa lại</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Đóng modal"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="space-y-5 p-6 text-xs">
          {/* Auth Box when locked */}
          {!isUnlocked ? (
            <form
              onSubmit={handleVerifyAdmin}
              className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-4 space-y-3"
            >
              <div className="flex items-center gap-2 font-extrabold text-slate-900 dark:text-slate-100">
                <KeyRound className="h-4 w-4 text-blue-600" />
                <span>Đăng nhập Quản trị (Admin) bằng ADMIN_TOKEN</span>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="password"
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  placeholder="Nhập ADMIN_TOKEN đã cấu hình trên Cloudflare..."
                  className="flex-1 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-xs font-mono text-slate-900 dark:text-slate-100"
                />
                <button
                  type="submit"
                  disabled={authLoading}
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-blue-700 px-4 py-2 font-extrabold text-white hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
                >
                  <ShieldCheck className="h-4 w-4" />
                  <span>{authLoading ? "Đang kiểm tra..." : "Xác thực & Mở khóa"}</span>
                </button>
              </div>
              {authError && (
                <div className="rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/40 px-3 py-2 font-bold text-red-700 dark:text-red-300">
                  {authError}
                </div>
              )}
            </form>
          ) : (
            /* Add / Edit + R2 Upload Form when unlocked */
            <form
              onSubmit={handleSaveItem}
              className="rounded-2xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/40 dark:bg-emerald-950/20 p-4 space-y-3"
            >
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 font-extrabold text-emerald-900 dark:text-emerald-200">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  <span>
                    {editingId !== null
                      ? `Đang chỉnh sửa bản ghi #${editingId}`
                      : "Thêm học liệu / thông báo mới vào D1 & R2"}
                  </span>
                </span>
                {editingId !== null && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(null);
                      setTitle("");
                      setDescription("");
                      setImageUrl("");
                    }}
                    className="font-bold text-slate-600 underline cursor-pointer"
                  >
                    Hủy sửa
                  </button>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-bold text-slate-700 dark:text-slate-300">
                    Tiêu đề *
                  </label>
                  <input
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="VD: Đề minh họa Toán 12..."
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-bold text-slate-700 dark:text-slate-300">
                    Ảnh minh họa R2 (Kéo thả hoặc Upload)
                  </label>
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDraggingFile(true);
                    }}
                    onDragLeave={() => setIsDraggingFile(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDraggingFile(false);
                      const dropped = e.dataTransfer.files?.[0];
                      if (dropped) {
                        void uploadFileToR2(dropped);
                      }
                    }}
                    className={`flex gap-1.5 rounded-xl p-0.5 transition ${
                      isDraggingFile
                        ? "ring-2 ring-blue-500 bg-blue-50/70 dark:bg-blue-950/40"
                        : ""
                    }`}
                  >
                    <input
                      value={imageUrl}
                      onChange={(e) => setImageUrl(e.target.value)}
                      placeholder="/api/files/uploads/..."
                      className="flex-1 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 font-mono text-[11px] text-slate-900 dark:text-slate-100"
                    />
                    <label className="inline-flex min-h-[38px] cursor-pointer items-center gap-1 rounded-xl border border-blue-300 dark:border-blue-700 bg-blue-50 dark:bg-blue-950/60 px-3 py-2 font-extrabold text-blue-800 dark:text-blue-200 hover:bg-blue-100 whitespace-nowrap">
                      <Upload className="h-3.5 w-3.5" />
                      <span>{uploadingImage ? "Đang tải..." : "Upload R2"}</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleUploadImageR2}
                        className="hidden"
                        disabled={uploadingImage}
                      />
                    </label>
                  </div>
                </div>
              </div>

              <div>
                <label className="mb-1 block font-bold text-slate-700 dark:text-slate-300">
                  Mô tả ngắn
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Ghi chú nội dung, lớp áp dụng hoặc hướng dẫn học sinh..."
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 font-extrabold text-white hover:bg-emerald-800 disabled:opacity-60 cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  <span>
                    {submitting
                      ? "Đang lưu..."
                      : editingId !== null
                        ? "Lưu cập nhật D1"
                        : "Thêm vào Kho D1"}
                  </span>
                </button>
              </div>
            </form>
          )}

          {actionMsg && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 px-3.5 py-2.5 font-bold text-blue-900 dark:text-blue-200"
            >
              {actionMsg}
            </div>
          )}

          {/* D1 Items List */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5 font-extrabold text-slate-800 dark:text-slate-200">
                  <Database className="h-4 w-4 text-indigo-600" />
                  <span>Kho tài nguyên Edge</span>
                </div>
                <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">
                  ·
                </span>
                <span className="font-mono text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                  {filteredItems.length}/{items.length} bản ghi
                  {cacheSource ? ` · ${cacheSource}` : ""}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                  <input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Lọc tài nguyên..."
                    className="w-40 sm:w-48 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-8 pr-2.5 py-1.5 text-xs focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={loadItems}
                  disabled={loadingItems}
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loadingItems ? "animate-spin" : ""}`} />
                  <span>Làm mới</span>
                </button>
              </div>
            </div>

            {loadingItems && items.length === 0 ? (
              <div className="grid gap-3 sm:grid-cols-2">
                {[1, 2].map((n) => (
                  <div
                    key={n}
                    className="h-44 animate-pulse rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800"
                  />
                ))}
              </div>
            ) : filteredItems.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-6 text-center text-slate-500">
                {items.length === 0
                  ? "Chưa có bản ghi nào trong bảng `items` của D1."
                  : "Không tìm thấy bản ghi nào khớp từ khóa lọc."}
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {filteredItems.map((it) => {
                  const showFallback = !it.image_url || Boolean(brokenImageIds[it.id]);
                  const isConfirmingDelete = confirmDeleteId === it.id;
                  return (
                    <div
                      key={it.id}
                      className="flex flex-col justify-between rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/60 p-3.5 space-y-2"
                    >
                      <div className="space-y-2">
                        {!showFallback ? (
                          <img
                            src={it.image_url}
                            alt={it.title}
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setBrokenImageIds((prev) => ({ ...prev, [it.id]: true }))
                            }
                            className="h-32 w-full rounded-xl object-cover border border-slate-100 dark:border-slate-700"
                          />
                        ) : (
                          <div className="flex h-20 items-center justify-center rounded-xl bg-gradient-to-br from-slate-100 to-slate-200/70 dark:from-slate-800 dark:to-slate-900 text-slate-400">
                            <ImagePlus className="h-5 w-5" />
                          </div>
                        )}
                        <div>
                          <div className="font-extrabold text-slate-900 dark:text-slate-100">
                            {it.title}
                          </div>
                          {it.description && (
                            <p className="mt-1 text-slate-600 dark:text-slate-300 leading-relaxed">
                              {it.description}
                            </p>
                          )}
                        </div>
                      </div>

                      {isUnlocked && (
                        <div className="flex items-center justify-end gap-1.5 border-t border-slate-100 dark:border-slate-700 pt-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(it.id);
                              setTitle(it.title);
                              setDescription(it.description || "");
                              setImageUrl(it.image_url || "");
                              setConfirmDeleteId(null);
                            }}
                            className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-600 px-2.5 py-1 font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                          >
                            <Edit3 className="h-3 w-3" />
                            <span>Sửa</span>
                          </button>
                          {isConfirmingDelete ? (
                            <>
                              <button
                                type="button"
                                onClick={() => handleDeleteItem(it.id)}
                                className="inline-flex min-h-[32px] items-center gap-1 rounded-lg bg-red-600 px-2.5 py-1 font-extrabold text-white hover:bg-red-700 cursor-pointer"
                              >
                                <span>Xác nhận xóa</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="inline-flex min-h-[32px] items-center rounded-lg border border-slate-200 dark:border-slate-600 px-2 py-1 font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                              >
                                <span>Hủy</span>
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(it.id)}
                              className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/40 px-2.5 py-1 font-bold text-red-700 dark:text-red-300 hover:bg-red-100 cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" />
                              <span>Xóa</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
