import React, { useCallback, useEffect, useState } from "react";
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
  ShieldCheck,
  Trash2,
  Unlock,
  Upload,
  X,
} from "lucide-react";

const ADMIN_SESSION_KEY = "tks_edge_admin_token";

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
  const [adminToken, setAdminToken] = useState<string>(() => {
    try {
      return sessionStorage.getItem(ADMIN_SESSION_KEY) || "";
    } catch {
      return "";
    }
  });
  const [isUnlocked, setIsUnlocked] = useState<boolean>(() => {
    try {
      return Boolean(sessionStorage.getItem(ADMIN_SESSION_KEY));
    } catch {
      return false;
    }
  });
  const [tokenInput, setTokenInput] = useState("");
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [items, setItems] = useState<EdgeWarehouseItem[]>([]);
  const [cacheSource, setCacheSource] = useState<"KV_CACHE" | "D1_DATABASE" | "">("");
  const [loadingItems, setLoadingItems] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  // Create / Edit Form
  const [editingId, setEditingId] = useState<number | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);

  const loadItems = useCallback(async () => {
    setLoadingItems(true);
    try {
      const res = await fetch("/api/items");
      if (!res.ok) throw new Error("Không tải được danh sách tài nguyên D1.");
      const json = (await res.json()) as {
        source?: "KV_CACHE" | "D1_DATABASE";
        data?: EdgeWarehouseItem[];
      };
      setCacheSource(json.source || "D1_DATABASE");
      setItems(Array.isArray(json.data) ? json.data : []);
    } catch {
      setItems([]);
      setCacheSource("");
    } finally {
      setLoadingItems(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      void loadItems();
    }
  }, [open, loadItems]);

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
        headers: {
          Authorization: `Bearer ${clean}`,
        },
      });
      const json = (await res.json()) as { success?: boolean; error?: string };
      if (!res.ok || !json.success) {
        setAuthError(json.error || "Sai Admin Token.");
        return;
      }
      sessionStorage.setItem(ADMIN_SESSION_KEY, clean);
      setAdminToken(clean);
      setIsUnlocked(true);
      setTokenInput("");
      setActionMsg("Đã xác thực Quản trị (Admin). Đã mở khóa Thêm / Sửa / Xóa & Upload ảnh R2.");
    } catch {
      setAuthError("Không thể kết nối máy chủ xác thực.");
    } finally {
      setAuthLoading(false);
    }
  };

  const handleAdminLogout = () => {
    sessionStorage.removeItem(ADMIN_SESSION_KEY);
    setAdminToken("");
    setIsUnlocked(false);
    setEditingId(null);
    setActionMsg("Đã khóa quyền Quản trị (Admin).");
  };

  const handleUploadImageR2 = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !adminToken) return;
    setUploadingImage(true);
    setActionMsg(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/upload", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${adminToken}`,
        },
        body: formData,
      });
      const json = (await res.json()) as { success?: boolean; url?: string; error?: string };
      if (!res.ok || !json.url) {
        throw new Error(json.error || "Upload ảnh lên R2 thất bại.");
      }
      setImageUrl(json.url);
      setActionMsg(`Đã upload ảnh lên Cloudflare R2: ${json.url}`);
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : "Lỗi upload R2.");
    } finally {
      setUploadingImage(false);
      e.target.value = "";
    }
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !adminToken) return;
    setSubmitting(true);
    setActionMsg(null);
    try {
      const isEdit = editingId !== null;
      const endpoint = isEdit ? `/api/items?id=${editingId}` : "/api/items";
      const res = await fetch(endpoint, {
        method: isEdit ? "PUT" : "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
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
          handleAdminLogout();
        }
        throw new Error(json.error || "Không thể lưu dữ liệu lên D1.");
      }
      setTitle("");
      setDescription("");
      setImageUrl("");
      setEditingId(null);
      setActionMsg(
        isEdit
          ? "Đã cập nhật bản ghi D1 và làm mới KV Cache."
          : "Đã thêm bản ghi mới vào D1 và làm mới KV Cache.",
      );
      await loadItems();
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : "Lỗi thao tác D1.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteItem = async (id: number) => {
    if (!adminToken) return;
    setActionMsg(null);
    try {
      const res = await fetch(`/api/items?id=${id}`, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${adminToken}`,
        },
      });
      const json = (await res.json()) as { success?: boolean; error?: string };
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Không thể xóa bản ghi.");
      }
      setActionMsg(`Đã xóa bản ghi #${id} và xóa cache KV.`);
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
                    Ảnh minh họa R2 (URL hoặc Upload)
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      value={imageUrl}
                      onChange={(e) => setImageUrl(e.target.value)}
                      placeholder="/api/files/uploads/..."
                      className="flex-1 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 font-mono text-[11px] text-slate-900 dark:text-slate-100"
                    />
                    <label className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-blue-300 dark:border-blue-700 bg-blue-50 dark:bg-blue-950/60 px-3 py-2 font-extrabold text-blue-800 dark:text-blue-200 hover:bg-blue-100">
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
            <div className="rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 px-3.5 py-2.5 font-bold text-blue-900 dark:text-blue-200">
              {actionMsg}
            </div>
          )}

          {/* D1 Items List */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-extrabold text-slate-800 dark:text-slate-200">
                <Database className="h-4 w-4 text-indigo-600" />
                <span>Danh sách Kho tài nguyên Edge ({items.length})</span>
                {cacheSource && (
                  <span className="rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-600 dark:text-slate-300">
                    {cacheSource}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={loadItems}
                disabled={loadingItems}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingItems ? "animate-spin" : ""}`} />
                <span>Làm mới</span>
              </button>
            </div>

            {items.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-6 text-center text-slate-500">
                Chưa có bản ghi nào trong bảng `items` của D1.
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {items.map((it) => (
                  <div
                    key={it.id}
                    className="flex flex-col justify-between rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/60 p-3.5 space-y-2"
                  >
                    <div className="space-y-2">
                      {it.image_url ? (
                        <img
                          src={it.image_url}
                          alt={it.title}
                          className="h-32 w-full rounded-xl object-cover border border-slate-100 dark:border-slate-700"
                        />
                      ) : (
                        <div className="flex h-20 items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-400">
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
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-600 px-2.5 py-1 font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                        >
                          <Edit3 className="h-3 w-3" />
                          <span>Sửa</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteItem(it.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/40 px-2.5 py-1 font-bold text-red-700 dark:text-red-300 hover:bg-red-100 cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" />
                          <span>Xóa</span>
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
