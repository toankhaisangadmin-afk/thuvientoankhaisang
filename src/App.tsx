import React, { useCallback, useEffect, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  Compass,
  Flame,
  GraduationCap,
  Snowflake,
  Sparkles,
  Star,
  Target,
  Trophy,
  User,
  X,
} from "lucide-react";
import VinaTestArenaModule from "./modules/vinatest/VinaTestArenaModule";
import type {
  MultipleChoiceQuestion,
  PersistedUserDatabase,
} from "./modules/vinatest/vinatest-types";

interface StudentProfile {
  uid: string;
  displayName: string;
  email: string;
  phoneNumber: string;
  roleLabel: string;
}

const DEFAULT_PROFILES: StudentProfile[] = [
  {
    uid: "ks-student-01",
    displayName: "Nguyễn Minh Khôi",
    email: "khoi.nguyen@toankhaisang.app",
    phoneNumber: "0368937458",
    roleLabel: "Học sinh lớp 12 · Khối A00",
  },
  {
    uid: "ks-teacher-01",
    displayName: "Thầy Duy Khai Sáng",
    email: "duy.gv@toankhaisang.app",
    phoneNumber: "0912345678",
    roleLabel: "Giáo viên Toán THPT",
  },
];

const PROFILE_LIST_STORAGE_KEY = "toankhaisang_profiles_v5";
const ACTIVE_PROFILE_STORAGE_KEY = "toankhaisang_active_uid_v5";

function getDbStorageKey(uid: string): string {
  return `toankhaisang_vinatest_db_v5_${uid}`;
}

function loadProfiles(): StudentProfile[] {
  try {
    const raw = localStorage.getItem(PROFILE_LIST_STORAGE_KEY);
    if (!raw) return DEFAULT_PROFILES;
    const parsed = JSON.parse(raw) as StudentProfile[];
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_PROFILES;
  } catch {
    return DEFAULT_PROFILES;
  }
}

function loadUserDatabase(uid: string): Partial<PersistedUserDatabase> | null {
  try {
    const raw = localStorage.getItem(getDbStorageKey(uid));
    if (!raw) return null;
    return JSON.parse(raw) as Partial<PersistedUserDatabase>;
  } catch {
    return null;
  }
}

export default function App() {
  const [profiles, setProfiles] = useState<StudentProfile[]>(loadProfiles);
  const [activeUid, setActiveUid] = useState<string>(() => {
    try {
      return localStorage.getItem(ACTIVE_PROFILE_STORAGE_KEY) || DEFAULT_PROFILES[0].uid;
    } catch {
      return DEFAULT_PROFILES[0].uid;
    }
  });

  const activeProfile =
    profiles.find((p) => p.uid === activeUid) || profiles[0] || DEFAULT_PROFILES[0];

  const [activeTab, setActiveTab] = useState<"overview" | "arena">("arena");
  const [showProfileModal, setShowProfileModal] = useState<boolean>(false);
  const [newProfileName, setNewProfileName] = useState<string>("");
  const [newProfileBlock, setNewProfileBlock] = useState<string>("Học sinh lớp 12 · Khối A00");

  const [userDb, setUserDb] = useState<Partial<PersistedUserDatabase> | null>(() =>
    loadUserDatabase(activeProfile.uid),
  );

  useEffect(() => {
    try {
      localStorage.setItem(ACTIVE_PROFILE_STORAGE_KEY, activeProfile.uid);
    } catch {
      // Ignore storage quota errors
    }
    setUserDb(loadUserDatabase(activeProfile.uid));
  }, [activeProfile.uid]);

  const handleDatabaseChange = useCallback(
    (nextDb: PersistedUserDatabase) => {
      setUserDb(nextDb);
      try {
        localStorage.setItem(getDbStorageKey(activeProfile.uid), JSON.stringify(nextDb));
      } catch {
        // Ignore storage quota errors
      }
    },
    [activeProfile.uid],
  );

  const handleCreateProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newProfileName.trim();
    if (!trimmed) return;
    const created: StudentProfile = {
      uid: `ks-user-${Date.now()}`,
      displayName: trimmed,
      email: `${trimmed.toLowerCase().replace(/\s+/g, ".")}@toankhaisang.app`,
      phoneNumber: String(Math.floor(1000000000 + Math.random() * 8999999999)),
      roleLabel: newProfileBlock.trim() || "Học viên Khai Sáng",
    };
    const nextList = [...profiles, created];
    setProfiles(nextList);
    try {
      localStorage.setItem(PROFILE_LIST_STORAGE_KEY, JSON.stringify(nextList));
    } catch {
      // Ignore storage errors
    }
    setActiveUid(created.uid);
    setNewProfileName("");
    setShowProfileModal(false);
  };

  const handleAskAiTutor = useCallback(
    async (
      prompt: string,
      question: MultipleChoiceQuestion,
      followUp?: {
        message: string;
        history: Array<{ role: "user" | "assistant"; text: string }>;
      },
    ): Promise<string> => {
      const response = await fetch("/api/ai-tutor", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          prompt,
          question: {
            id: question.id,
            content: question.content,
            grade: question.grade,
            chapter: question.chapter,
            topic: question.topic,
            questionCategory: question.questionCategory,
            difficulty: question.difficulty,
          },
          followUpMessage: followUp?.message,
          conversationHistory: followUp?.history,
        }),
      });

      const payload = (await response.json()) as { reply?: string; error?: string };
      if (!response.ok || !payload.reply) {
        throw new Error(payload.error || "Không thể nhận phản hồi từ Gia sư AI Socratic.");
      }
      return payload.reply;
    },
    [],
  );

  const summaryStars = userDb?.stars ?? 20;
  const summaryXp = userDb?.xp ?? 240;
  const summaryStreak = userDb?.streak?.currentStreakDays ?? userDb?.studyGoal?.currentStreakDays ?? 3;
  const summaryStreakStatus = userDb?.streak?.todayStatus ?? "NOT_STREAK";
  const summaryGoalScore = userDb?.studyGoal?.targetScore ?? 9.0;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* 3-Zone Top Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          {/* Zone 1: Brand Identity */}
          <div className="flex items-center gap-2.5">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-blue-700 text-white">
              <GraduationCap className="h-5 w-5" />
            </div>
            <div>
              <div className="font-display text-base font-extrabold tracking-tight text-slate-900">
                Toán Khai Sáng
              </div>
              <div className="text-[11px] font-semibold text-slate-500">
                toankhaisang.app · Luyện thi 2025–2026
              </div>
            </div>
          </div>

          {/* Zone 2: Primary Navigation */}
          <nav className="flex items-center gap-1.5 rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setActiveTab("overview")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
                activeTab === "overview"
                  ? "bg-white text-slate-900 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Compass className="h-3.5 w-3.5" />
              <span>Tổng quan</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("arena")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-extrabold transition cursor-pointer ${
                activeTab === "arena"
                  ? "bg-blue-700 text-white shadow-xs"
                  : "text-blue-700 hover:bg-blue-50"
              }`}
            >
              <Trophy className="h-3.5 w-3.5" />
              <span>Đấu Trường &amp; Kho Đề 2025</span>
            </button>
          </nav>

          {/* Zone 3: User Account & Gamification Summary */}
          <div className="flex items-center gap-2">
            <div className="hidden sm:flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700">
              <span className="inline-flex items-center gap-1 text-amber-600 font-mono">
                <Star className="h-3.5 w-3.5 fill-amber-500" />
                {summaryStars}
              </span>
              <span className="text-slate-300">|</span>
              <span className="inline-flex items-center gap-1 text-indigo-700 font-mono">
                <Sparkles className="h-3.5 w-3.5" />
                {summaryXp} XP
              </span>
              <span className="text-slate-300">|</span>
              <span
                className={`inline-flex items-center gap-1 font-mono ${
                  summaryStreakStatus === "FREEZE" ? "text-sky-700" : "text-orange-600"
                }`}
              >
                {summaryStreakStatus === "FREEZE" ? (
                  <Snowflake className="h-3.5 w-3.5" />
                ) : (
                  <Flame className="h-3.5 w-3.5" />
                )}
                {summaryStreak}d
              </span>
            </div>

            <button
              type="button"
              onClick={() => setShowProfileModal(true)}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 hover:border-blue-500 cursor-pointer"
            >
              <User className="h-3.5 w-3.5 text-blue-600" />
              <span className="max-w-36 truncate">{activeProfile.displayName}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Account Switcher Modal */}
      {showProfileModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-extrabold text-slate-900">
                Hồ sơ Học viên / Giáo viên (toankhaisang.app)
              </h3>
              <button
                type="button"
                onClick={() => setShowProfileModal(false)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-2">
              {profiles.map((p) => {
                const isSelected = p.uid === activeProfile.uid;
                return (
                  <button
                    key={p.uid}
                    type="button"
                    onClick={() => {
                      setActiveUid(p.uid);
                      setShowProfileModal(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-xl border p-3 text-left text-xs transition cursor-pointer ${
                      isSelected
                        ? "border-blue-600 bg-blue-50 text-blue-950"
                        : "border-slate-200 hover:border-slate-300"
                    }`}
                  >
                    <div>
                      <div className="font-extrabold text-sm">{p.displayName}</div>
                      <div className="text-slate-500">{p.roleLabel}</div>
                    </div>
                    {isSelected && (
                      <span className="rounded-md bg-blue-600 px-2 py-0.5 text-[10px] font-bold text-white">
                        Đang dùng
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <form
              onSubmit={handleCreateProfile}
              className="space-y-2.5 border-t border-slate-200 pt-3 text-xs"
            >
              <div className="font-bold text-slate-800">Tạo hồ sơ mới (Lưu tiến độ riêng):</div>
              <input
                value={newProfileName}
                onChange={(e) => setNewProfileName(e.target.value)}
                placeholder="Họ và tên (VD: Trần Gia Bảo)"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 focus:border-blue-600 focus:outline-none"
              />
              <input
                value={newProfileBlock}
                onChange={(e) => setNewProfileBlock(e.target.value)}
                placeholder="Khối / Lớp (VD: Học sinh lớp 12 · Khối B00)"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 focus:border-blue-600 focus:outline-none"
              />
              <button
                type="submit"
                className="w-full rounded-xl bg-blue-700 py-2.5 text-xs font-extrabold text-white hover:bg-blue-800 cursor-pointer"
              >
                + Tạo &amp; Chuyển sang hồ sơ này
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="pb-12">
        {activeTab === "overview" ? (
          <div className="mx-auto max-w-6xl space-y-6 p-4 pt-6">
            <section className="rounded-3xl border border-slate-200 bg-white p-6 md:p-8">
              <div className="grid gap-6 md:grid-cols-12 items-center">
                <div className="md:col-span-8 space-y-3">
                  <span className="inline-flex items-center gap-1.5 rounded-md bg-blue-50 px-2.5 py-1 text-xs font-extrabold text-blue-800">
                    <Target className="h-3.5 w-3.5" />
                    <span>HỆ SINH THÁI TOÁN KHAI SÁNG 2025–2026</span>
                  </span>
                  <h1 className="text-2xl md:text-3xl font-extrabold text-slate-900 leading-tight">
                    Chào {activeProfile.displayName}, sẵn sàng chinh phục mục tiêu{" "}
                    <span className="text-blue-700">{summaryGoalScore}/10 điểm</span>
                  </h1>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    Phòng luyện thi CBT chuẩn cấu trúc 3 phần Bộ GD&amp;ĐT (Trắc nghiệm 4 lựa chọn,
                    Đúng/Sai lũy tiến 4 ý, Trả lời ngắn), tích hợp kho 2.067 đề thi thật THPTQG &amp;
                    ĐGNL, bản đồ vi kỹ năng và Gia sư AI Socratic.
                  </p>
                  <div className="flex flex-wrap gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => setActiveTab("arena")}
                      className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-5 py-3 text-sm font-extrabold text-white hover:bg-blue-800 cursor-pointer"
                    >
                      <Trophy className="h-4 w-4" />
                      <span>Vào Đấu Trường &amp; Kho Đề 2025</span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="md:col-span-4 grid grid-cols-2 gap-3">
                  <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                    <div className="text-xs font-bold text-slate-500">Ví Sao thưởng</div>
                    <div className="mt-1 text-2xl font-extrabold text-amber-600 font-mono">
                      {summaryStars}
                    </div>
                  </div>
                  <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                    <div className="text-xs font-bold text-slate-500">Điểm kinh nghiệm</div>
                    <div className="mt-1 text-2xl font-extrabold text-indigo-700 font-mono">
                      {summaryXp} XP
                    </div>
                  </div>
                  <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                    <div className="text-xs font-bold text-slate-500">Chuỗi Streak</div>
                    <div className="mt-1 text-xl font-extrabold text-orange-600 font-mono">
                      {summaryStreak} ngày
                    </div>
                    <div className="text-[10px] font-bold text-slate-500 mt-0.5">
                      {summaryStreakStatus}
                    </div>
                  </div>
                  <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                    <div className="text-xs font-bold text-slate-500">Kho Đề Chính Thức</div>
                    <div className="mt-1 text-xl font-extrabold text-emerald-700 font-mono">
                      2.067 đề
                    </div>
                    <div className="text-[10px] font-bold text-slate-500 mt-0.5">
                      THPTQG + ĐGNL
                    </div>
                  </div>
                </div>
              </div>
            </section>

            <section className="grid gap-4 md:grid-cols-3">
              <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-2">
                <BookOpen className="h-5 w-5 text-blue-600" />
                <h2 className="text-base font-extrabold text-slate-900">
                  Kho 2.067 Đề Thi &amp; Xuất Word / PDF
                </h2>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Tra cứu 1.637 đề THPT Quốc gia và 430 đề ĐGNL/ĐGTD (HSA, V-ACT, TSA). Rút đề
                  theo Ma trận 3 phần và tải về file Word (.doc) hoặc in bản PDF A4 tức thì.
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-2">
                <Sparkles className="h-5 w-5 text-indigo-600" />
                <h2 className="text-base font-extrabold text-slate-900">
                  Gia Sư AI Socratic RAG 3 Nấc
                </h2>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Phân tích dựa trên lời giải chuẩn 4 bước và bẫy phòng thi của từng câu hỏi để gợi
                  mở tư duy từng bước, kèm hiển thị công thức toán KaTeX sắc nét.
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-2">
                <Flame className="h-5 w-5 text-orange-600" />
                <h2 className="text-base font-extrabold text-slate-900">
                  Streak 3 Trạng Thái &amp; Vi Kỹ Năng
                </h2>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Hỗ trợ chế độ STREAK, FREEZE (Đóng băng bảo vệ chuỗi), và bản đồ phân tích điểm
                  mạnh/yếu tới từng dạng toán vi mô (questionCategory).
                </p>
              </div>
            </section>
          </div>
        ) : (
          <div className="pt-3">
            <VinaTestArenaModule
              currentUser={activeProfile}
              currentUserName={activeProfile.displayName}
              initialDatabase={userDb}
              onDatabaseChange={handleDatabaseChange}
              onAskAiTutor={handleAskAiTutor}
            />
          </div>
        )}
      </main>
    </div>
  );
}
