import React, { useEffect, useMemo, useState } from "react";
import {
  Award,
  BookmarkCheck,
  CheckCircle2,
  Clock,
  HandHelping,
  HeartHandshake,
  LogIn,
  MessageSquare,
  Play,
  Plus,
  RotateCcw,
  Send,
  Sparkles,
  Star,
  Trash2,
} from "lucide-react";
import { MathToolbar } from "../../components/MathToolbar";
import { MathRenderer } from "../vinatest/MathRenderer";
import { isValidQuestionContent } from "../vinatest/vinatest-importer";
import type {
  CanonicalQuestionDoc,
  MultipleChoiceQuestion,
  PeerHelpMessageDoc,
  PeerHelpTicketDoc,
  PersonaMode,
  PersonalVaultItemDoc,
  UserProfileDoc,
} from "../vinatest/vinatest-types";
import {
  claimHelpTicket,
  createHelpTicket,
  deleteVaultItem,
  recordVaultReviewProgress,
  resolveHelpTicket,
  savePersonalVaultItem,
  sendHelpMessage,
  subscribeHelpMessages,
  toggleVaultMastered,
} from "../../services/firestoreEcosystem";

export interface PersonalVaultAndPeerHelpPanelProps {
  uid: string | null;
  displayName: string;
  personaMode: PersonaMode;
  vaultItems: PersonalVaultItemDoc[];
  helpTickets: PeerHelpTicketDoc[];
  communityHelpers: UserProfileDoc[];
  canonicalQuestions: CanonicalQuestionDoc[];
  seedQuestions: MultipleChoiceQuestion[];
  onRequireSignIn: () => void;
  onPracticeQuestions?: (title: string, questions: MultipleChoiceQuestion[]) => void;
}

export const PersonalVaultAndPeerHelpPanel: React.FC<PersonalVaultAndPeerHelpPanelProps> = ({
  uid,
  displayName,
  personaMode,
  vaultItems,
  helpTickets,
  communityHelpers,
  canonicalQuestions,
  seedQuestions,
  onRequireSignIn,
  onPracticeQuestions,
}) => {
  const [section, setSection] = useState<"vault" | "peer_help">("peer_help");

  // Vault Creation Form
  const [vaultTitle, setVaultTitle] = useState("");
  const [vaultNote, setVaultNote] = useState("");
  const [vaultSelectedQuestionId, setVaultSelectedQuestionId] = useState("");
  const [selectedIdsForDeck, setSelectedIdsForDeck] = useState<string[]>([]);

  // Peer Help Ticket Form
  const [ticketQuestionId, setTicketQuestionId] = useState("");
  const [ticketCustomStem, setTicketCustomStem] = useState("");
  const [ticketAttemptNote, setTicketAttemptNote] = useState("");
  const [ticketTargetHelper, setTicketTargetHelper] = useState<
    "peer_top" | "volunteer" | "teacher" | "any"
  >("any");
  const [ticketFilter, setTicketFilter] = useState<"all" | "open" | "mine" | "helping">("all");
  const [activeTicketId, setActiveTicketId] = useState<string>("");
  const [ticketMessages, setTicketMessages] = useState<PeerHelpMessageDoc[]>([]);
  const [chatInput, setChatInput] = useState("");

  const [banner, setBanner] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const validQuestions = useMemo(() => {
    const map = new Map<string, MultipleChoiceQuestion>();
    for (const q of seedQuestions) {
      if (isValidQuestionContent(q)) map.set(q.id, q);
    }
    for (const q of canonicalQuestions) {
      map.set(q.id, q);
    }
    return [...map.values()];
  }, [seedQuestions, canonicalQuestions]);

  const questionById = useMemo(
    () => new Map(validQuestions.map((q) => [q.id, q])),
    [validQuestions],
  );

  const rankedHelpers = useMemo(() => {
    return [...communityHelpers]
      .sort((a, b) => (b.mentorXp || 0) - (a.mentorXp || 0) || (b.xp || 0) - (a.xp || 0))
      .slice(0, 6);
  }, [communityHelpers]);

  const filteredTickets = useMemo(() => {
    return helpTickets.filter((t) => {
      if (ticketFilter === "open") return t.status === "open";
      if (ticketFilter === "mine") return uid && t.requesterId === uid;
      if (ticketFilter === "helping") return uid && t.assignedHelperId === uid;
      return true;
    });
  }, [helpTickets, ticketFilter, uid]);

  const activeTicket =
    filteredTickets.find((t) => t.id === activeTicketId) || filteredTickets[0] || null;

  useEffect(() => {
    if (!uid || !activeTicket?.id) {
      setTicketMessages([]);
      return;
    }
    const unsub = subscribeHelpMessages(activeTicket.id, setTicketMessages);
    return () => unsub();
  }, [uid, activeTicket?.id]);

  if (!uid) {
    return (
      <div className="mx-auto max-w-4xl p-4 pt-8">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center space-y-4">
          <div className="mx-auto grid h-12 w-12 place-items-center rounded-xl bg-emerald-50 text-emerald-700">
            <HeartHandshake className="h-6 w-6" />
          </div>
          <h2 className="text-xl font-extrabold text-slate-900">
            Thư Viện Riêng &amp; Cộng Đồng Trợ Giúp Đồng Đẳng
          </h2>
          <p className="mx-auto max-w-xl text-sm text-slate-600 leading-relaxed">
            Đăng nhập bằng Google để lưu sổ tay câu hỏi hay, tạo bộ đề tự luyện cá nhân và mở phiếu
            nhờ bạn giỏi, tình nguyện viên hoặc thầy cô hướng dẫn từng bước giải toán.
          </p>
          <button
            type="button"
            onClick={onRequireSignIn}
            className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-5 py-3 text-sm font-extrabold text-white hover:bg-blue-800 cursor-pointer"
          >
            <LogIn className="h-4 w-4" />
            <span>Đăng nhập Google để tiếp tục</span>
          </button>
        </div>
      </div>
    );
  }

  const handleAddVaultItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vaultTitle.trim()) return;
    try {
      await savePersonalVaultItem(uid, {
        itemType: selectedIdsForDeck.length > 0 ? "custom_deck" : "saved_question",
        title: vaultTitle.trim(),
        questionId: vaultSelectedQuestionId || undefined,
        questionIds: selectedIdsForDeck.length > 0 ? selectedIdsForDeck : undefined,
        note: vaultNote.trim(),
        mastered: false,
      });
      setVaultTitle("");
      setVaultNote("");
      setSelectedIdsForDeck([]);
      setBanner({ type: "ok", text: "Đã lưu vào Thư viện học tập riêng của bạn!" });
    } catch (err) {
      setBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Không thể lưu vào thư viện.",
      });
    }
  };

  const handleOpenTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    const chosenQ = ticketQuestionId ? questionById.get(ticketQuestionId) : undefined;
    const stem = ticketCustomStem.trim() || chosenQ?.content || "";
    if (!stem) {
      setBanner({
        type: "err",
        text: "Hãy chọn 1 câu hỏi từ kho hoặc nhập nội dung bài toán cần trợ giúp.",
      });
      return;
    }

    try {
      const id = await createHelpTicket({
        requesterId: uid,
        requesterName: displayName,
        subjectId: chosenQ?.subjectId || "math",
        questionId: chosenQ?.id || `custom-${Date.now()}`,
        questionContent: stem,
        studentAttemptNote: ticketAttemptNote.trim(),
        targetHelperType: ticketTargetHelper,
      });
      setActiveTicketId(id);
      setTicketCustomStem("");
      setTicketAttemptNote("");
      setBanner({
        type: "ok",
        text: "Đã mở phiếu nhờ trợ giúp! Các bạn giỏi, tình nguyện viên và thầy cô đã nhận được thông báo.",
      });
    } catch (err) {
      setBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Không thể mở phiếu trợ giúp.",
      });
    }
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTicket || !chatInput.trim()) return;
    const senderRole: "requester" | "helper" | "teacher" =
      activeTicket.requesterId === uid
        ? "requester"
        : personaMode === "teacher"
          ? "teacher"
          : "helper";
    try {
      await sendHelpMessage({
        ticketId: activeTicket.id,
        senderId: uid,
        senderName: displayName,
        senderRole,
        content: chatInput.trim(),
      });
      setChatInput("");
    } catch (err) {
      setBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Không thể gửi tin nhắn.",
      });
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4 pt-5">
      {/* Header */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 rounded-md bg-emerald-50 px-2.5 py-1 text-[11px] font-extrabold text-emerald-800">
              <HeartHandshake className="h-3.5 w-3.5" />
              <span>TRỤ CỘT 5 · THƯ VIỆN RIÊNG &amp; MẠNG LƯỚI TRỢ GIÚP ĐỒNG ĐẲNG</span>
            </div>
            <h1 className="text-xl font-extrabold text-slate-900">
              Sổ tay Cá nhân hóa &amp; Ghép cặp Bạn giỏi / Tình nguyện viên / Thầy cô
            </h1>
          </div>

          <div className="flex gap-1.5 rounded-xl bg-slate-100 p-1 text-xs">
            <button
              type="button"
              onClick={() => setSection("peer_help")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 font-extrabold transition cursor-pointer ${
                section === "peer_help"
                  ? "bg-white text-slate-900 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <HandHelping className="h-3.5 w-3.5 text-emerald-700" />
              <span>Nhờ Trợ Giúp &amp; Mentor ({helpTickets.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setSection("vault")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 font-extrabold transition cursor-pointer ${
                section === "vault"
                  ? "bg-white text-slate-900 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <BookmarkCheck className="h-3.5 w-3.5 text-blue-700" />
              <span>Thư viện Riêng ({vaultItems.length})</span>
            </button>
          </div>
        </div>
      </section>

      {banner && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs font-bold flex items-center justify-between gap-2 ${
            banner.type === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-red-200 bg-red-50 text-red-900"
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} className="underline cursor-pointer">
            Đóng
          </button>
        </div>
      )}

      {section === "vault" ? (
        /* PILLAR 5A: STUDENT PERSONAL VAULT */
        <div className="grid gap-5 lg:grid-cols-12 items-start">
          <form
            onSubmit={handleAddVaultItem}
            className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-5 space-y-3 text-xs"
          >
            <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
              <Plus className="h-4 w-4 text-blue-700" />
              <span>Tạo Ghi chú / Bộ Đề Tự Luyện Riêng</span>
            </h2>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                Tiêu đề mục lưu / Bộ đề riêng
              </label>
              <input
                required
                value={vaultTitle}
                onChange={(e) => setVaultTitle(e.target.value)}
                placeholder="VD: Các câu bẫy Cực trị hay sai của tôi"
                className="w-full rounded-xl border border-slate-300 px-3 py-2"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                Gắn câu hỏi từ Kho (tùy chọn)
              </label>
              <select
                value={vaultSelectedQuestionId}
                onChange={(e) => setVaultSelectedQuestionId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-2.5 py-2"
              >
                <option value="">-- Chỉ ghi chú / hoặc chọn câu hỏi --</option>
                {validQuestions.slice(0, 40).map((q) => (
                  <option key={q.id} value={q.id}>
                    [{q.subjectId}] {q.questionCategory || q.topic || q.content.slice(0, 50)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                Chọn nhiều câu để gom thành Bộ Đề Tự Luyện ({selectedIdsForDeck.length} đã chọn)
              </label>
              <div className="max-h-40 space-y-1.5 overflow-y-auto rounded-xl border border-slate-200 p-2">
                {validQuestions.slice(0, 20).map((q) => {
                  const checked = selectedIdsForDeck.includes(q.id);
                  return (
                    <label
                      key={q.id}
                      className="flex items-start gap-2 rounded-lg p-1.5 hover:bg-slate-50 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedIdsForDeck((prev) =>
                            checked ? prev.filter((id) => id !== q.id) : [...prev, q.id],
                          )
                        }
                        className="mt-0.5 accent-blue-700"
                      />
                      <span className="line-clamp-1 text-slate-700">
                        {q.questionCategory || q.content}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                Ghi chú rút kinh nghiệm
              </label>
              <textarea
                rows={3}
                value={vaultNote}
                onChange={(e) => setVaultNote(e.target.value)}
                placeholder="Ghi lại lỗi sai thường gặp hoặc mẹo bấm máy Casio cho dạng này..."
                className="w-full rounded-xl border border-slate-300 p-2.5"
              />
            </div>

            <button
              type="submit"
              className="w-full rounded-xl bg-blue-700 py-2.5 font-extrabold text-white hover:bg-blue-800 cursor-pointer"
            >
              Lưu vào Thư viện Riêng
            </button>
          </form>

          <section className="lg:col-span-7 space-y-3">
            {vaultItems.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
                Thư viện riêng chưa có mục nào. Khi làm đề ở Đấu Trường, bạn có thể bấm nút "Lưu
                vào Thư viện" ở bất kỳ câu hỏi nào hoặc tự tạo ở cột bên trái!
              </div>
            ) : (
              vaultItems.map((item) => {
                const singleQ = item.questionId ? questionById.get(item.questionId) : undefined;
                const deckQs = (item.questionIds || [])
                  .map((id) => questionById.get(id))
                  .filter((x): x is MultipleChoiceQuestion => Boolean(x));
                const practiceList = deckQs.length > 0 ? deckQs : singleQ ? [singleQ] : [];
                const stage = item.reviewStage ?? (item.mastered ? 4 : 0);
                const nextDue = item.nextReviewAt ?? 0;
                const isDueNow = !item.mastered && (nextDue === 0 || nextDue <= Date.now());
                const daysUntil = nextDue > Date.now() ? Math.ceil((nextDue - Date.now()) / 86_400_000) : 0;

                return (
                  <div
                    key={item.id}
                    className={`rounded-2xl border p-4 text-xs space-y-2.5 ${
                      item.mastered
                        ? "border-emerald-200 bg-emerald-50/30"
                        : isDueNow
                          ? "border-amber-300 bg-amber-50/30"
                          : "border-slate-200 bg-white"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="text-[11px] font-semibold text-slate-500">
                          <span className={item.itemType === "custom_deck" ? "text-indigo-700" : "text-blue-700"}>
                            {item.itemType === "custom_deck"
                              ? `Bộ đề riêng (${practiceList.length} câu)`
                              : "Câu hỏi đã lưu"}
                          </span>
                          {" · "}
                          <span className="font-mono">Cấp độ ghi nhớ {stage}/4</span>
                          {" · "}
                          {item.mastered ? (
                            <span className="text-emerald-700 font-bold">Đã thuộc vững</span>
                          ) : isDueNow ? (
                            <span className="text-amber-700 font-bold">Đến hạn ôn hôm nay</span>
                          ) : (
                            <span className="inline-flex items-center gap-1">
                              <Clock className="h-3 w-3" /> Ôn lại sau {daysUntil} ngày
                            </span>
                          )}
                        </div>
                        <h3 className="text-sm font-extrabold text-slate-900">{item.title}</h3>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {practiceList.length > 0 && onPracticeQuestions && (
                          <button
                            type="button"
                            onClick={() => onPracticeQuestions(item.title, practiceList)}
                            className="inline-flex items-center gap-1 rounded-lg bg-blue-700 px-2.5 py-1.5 font-bold text-white hover:bg-blue-800 cursor-pointer"
                          >
                            <Play className="h-3 w-3" />
                            <span>Luyện ngay</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => recordVaultReviewProgress(uid, item.id, stage, true)}
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 font-bold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                          title="Đẩy lịch ôn tập lên chu kỳ dài hơn (1 → 3 → 7 → 14 ngày)"
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          <span>Nhớ vững (+chu kỳ)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => recordVaultReviewProgress(uid, item.id, stage, false)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                          title="Đưa về ôn lại ngày mai"
                        >
                          <RotateCcw className="h-3 w-3" />
                          <span>Ôn lại</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleVaultMastered(uid, item.id, !item.mastered)}
                          className={`rounded-lg px-2 py-1.5 font-bold cursor-pointer ${
                            item.mastered
                              ? "bg-emerald-600 text-white"
                              : "border border-slate-300 text-slate-600"
                          }`}
                        >
                          {item.mastered ? "Xong" : "Thuộc"}
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteVaultItem(uid, item.id)}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                          aria-label="Xóa mục"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {singleQ && (
                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-slate-800">
                        <MathRenderer text={singleQ.content} />
                      </div>
                    )}

                    {item.note && (
                      <div className="text-slate-700 whitespace-pre-line">
                        <strong>Ghi chú:</strong> {item.note}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </section>
        </div>
      ) : (
        /* PILLAR 5B: PEER / VOLUNTEER / TEACHER HELP MARKETPLACE */
        <div className="space-y-5">
          {/* Mentor Impact Bar (especially motivating for Volunteers & Teachers) */}
          {(() => {
            const myHelpedTickets = helpTickets.filter((t) => t.assignedHelperId === uid);
            const myResolvedCount = myHelpedTickets.filter((t) => t.status === "resolved").length;
            const openQueueCount = helpTickets.filter((t) => t.status === "open").length;
            const myProfile = communityHelpers.find((u) => u.uid === uid);
            return (
              <section className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                    <span>Gợi ý Người hỗ trợ tích cực &amp; Tác động Mentor</span>
                  </h2>
                  <div className="text-xs font-semibold text-slate-600">
                    Đang chờ hỗ trợ: <strong className="font-mono text-amber-700">{openQueueCount}</strong> · Bạn đã nhận:{" "}
                    <strong className="font-mono text-blue-700">{myHelpedTickets.length}</strong> · Giải xong:{" "}
                    <strong className="font-mono text-emerald-700">{myResolvedCount}</strong> ·{" "}
                    <strong className="font-mono text-indigo-700">{myProfile?.mentorXp || 0} M-XP</strong>
                  </div>
                </div>
                <div className="grid gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
                  {rankedHelpers.map((h) => (
                    <div
                      key={h.uid}
                      className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs space-y-1"
                    >
                      <div className="font-extrabold text-slate-900 truncate">{h.displayName}</div>
                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <span className="font-semibold">
                          {h.personaMode === "teacher"
                            ? "Giáo viên"
                            : h.personaMode === "volunteer"
                              ? "Tình nguyện viên"
                              : "Bạn học giỏi"}
                        </span>
                        <span className="font-mono font-bold text-amber-700 tabular-nums">
                          {h.mentorXp || 0} M-XP
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            );
          })()}

          <div className="grid gap-5 lg:grid-cols-12 items-start">
            {/* Left 5 cols: Create Help Ticket + Queue */}
            <div className="lg:col-span-5 space-y-4">
              <form
                onSubmit={handleOpenTicket}
                className="rounded-2xl border border-emerald-200 bg-white p-4 space-y-3 text-xs"
              >
                <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                  <HandHelping className="h-4 w-4 text-emerald-700" />
                  <span>Mở Phiếu Nhờ Trợ Giúp Bài Khó</span>
                </h3>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Chọn câu hỏi trong Kho (hoặc nhập đề ở ô dưới)
                  </label>
                  <select
                    value={ticketQuestionId}
                    onChange={(e) => setTicketQuestionId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-2.5 py-2"
                  >
                    <option value="">-- Nhập câu hỏi tự do bên dưới --</option>
                    {validQuestions.slice(0, 40).map((q) => (
                      <option key={q.id} value={q.id}>
                        [{q.subjectId}] {q.questionCategory || q.content.slice(0, 55)}
                      </option>
                    ))}
                  </select>
                </div>

                {!ticketQuestionId && (
                  <textarea
                    rows={2}
                    value={ticketCustomStem}
                    onChange={(e) => setTicketCustomStem(e.target.value)}
                    placeholder="Dán nội dung câu hỏi hoặc công thức LaTeX $...$ em cần giúp..."
                    className="w-full rounded-xl border border-slate-300 p-2.5"
                  />
                )}

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Chỗ em đang vướng / Đã thử làm tới đâu?
                  </label>
                  <input
                    value={ticketAttemptNote}
                    onChange={(e) => setTicketAttemptNote(e.target.value)}
                    placeholder="VD: Em tính đạo hàm xong nhưng không biết xét dấu tham số m..."
                    className="w-full rounded-xl border border-slate-300 px-3 py-2"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2 items-center">
                  <select
                    value={ticketTargetHelper}
                    onChange={(e) =>
                      setTicketTargetHelper(
                        e.target.value as "peer_top" | "volunteer" | "teacher" | "any",
                      )
                    }
                    className="rounded-xl border border-slate-300 px-2.5 py-2 font-semibold"
                  >
                    <option value="any">Ưu tiên ai rảnh nhất</option>
                    <option value="peer_top">Bạn cùng lớp học giỏi</option>
                    <option value="volunteer">Tình nguyện viên Khai Sáng</option>
                    <option value="teacher">Nhờ Thầy/Cô hướng dẫn</option>
                  </select>
                  <button
                    type="submit"
                    className="rounded-xl bg-emerald-600 py-2 font-extrabold text-white hover:bg-emerald-700 cursor-pointer"
                  >
                    Gửi Phiếu Nhờ Giúp
                  </button>
                </div>
              </form>

              <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5">
                <div className="flex flex-wrap gap-1 text-[11px]">
                  {[
                    { id: "all", label: "Tất cả" },
                    { id: "open", label: "Đang cần giúp" },
                    { id: "mine", label: "Tôi hỏi" },
                    { id: "helping", label: "Tôi hỗ trợ" },
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setTicketFilter(f.id as typeof ticketFilter)}
                      className={`rounded-lg px-2.5 py-1 font-bold cursor-pointer ${
                        ticketFilter === f.id
                          ? "bg-slate-900 text-white"
                          : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                <div className="max-h-[380px] space-y-2 overflow-y-auto pr-1">
                  {filteredTickets.map((t) => {
                    const selected = activeTicket?.id === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setActiveTicketId(t.id)}
                        className={`w-full rounded-xl border p-3 text-left text-xs space-y-1.5 cursor-pointer ${
                          selected
                            ? "border-emerald-600 bg-emerald-50/40"
                            : "border-slate-200 hover:border-slate-300"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-extrabold text-slate-900">{t.requesterName}</span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold ${
                              t.status === "open"
                                ? "bg-amber-100 text-amber-800"
                                : t.status === "in_progress"
                                  ? "bg-blue-100 text-blue-800"
                                  : "bg-emerald-100 text-emerald-800"
                            }`}
                          >
                            {t.status === "open"
                              ? "Đang mở"
                              : t.status === "in_progress"
                                ? `Đang hỗ trợ: ${t.assignedHelperName || ""}`
                                : "Đã giải xong"}
                          </span>
                        </div>
                        <div className="line-clamp-2 text-slate-700">
                          <MathRenderer text={t.questionContent} />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Right 7 cols: Active Ticket Workspace & KaTeX Chat */}
            <section className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
              {!activeTicket ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  Chọn 1 phiếu trợ giúp bên trái để xem đề bài và tham gia hướng dẫn bạn cùng lớp.
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                    <div>
                      <div className="text-[11px] font-bold text-slate-500">
                        Người hỏi: <strong className="text-slate-900">{activeTicket.requesterName}</strong>{" "}
                        · Mong muốn:{" "}
                        <span className="text-emerald-700 font-bold">
                          {activeTicket.targetHelperType === "teacher"
                            ? "Thầy/Cô"
                            : activeTicket.targetHelperType === "volunteer"
                              ? "Tình nguyện viên"
                              : activeTicket.targetHelperType === "peer_top"
                                ? "Bạn giỏi"
                                : "Bất kỳ"}
                        </span>
                      </div>
                      <h3 className="text-sm font-extrabold text-slate-900">
                        Phòng Kèm Cặp 1-1 · Phiếu {activeTicket.id}
                      </h3>
                    </div>

                    <div className="flex flex-wrap gap-2 text-xs">
                      {activeTicket.status === "open" && activeTicket.requesterId !== uid && (
                        <button
                          type="button"
                          onClick={() => claimHelpTicket(activeTicket.id, uid, displayName)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-3.5 py-2 font-extrabold text-white hover:bg-blue-800 cursor-pointer"
                        >
                          <Award className="h-3.5 w-3.5" />
                          <span>Nhận hỗ trợ bạn ngay</span>
                        </button>
                      )}
                      {activeTicket.status !== "resolved" && activeTicket.requesterId === uid && (
                        <button
                          type="button"
                          onClick={() => resolveHelpTicket(activeTicket.id, 5)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 font-extrabold text-white hover:bg-emerald-700 cursor-pointer"
                        >
                          <Star className="h-3.5 w-3.5 fill-white" />
                          <span>Đã hiểu bài &amp; Cảm ơn 5★</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs space-y-2">
                    <div className="font-bold text-slate-500">Nội dung câu hỏi:</div>
                    <div className="text-sm text-slate-900 leading-relaxed">
                      <MathRenderer text={activeTicket.questionContent} />
                    </div>
                    {activeTicket.studentAttemptNote && (
                      <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-amber-950">
                        <strong>Chỗ bạn đang bí:</strong> {activeTicket.studentAttemptNote}
                      </div>
                    )}
                  </div>

                  {/* Conversation Messages */}
                  <div className="max-h-72 space-y-2.5 overflow-y-auto rounded-xl border border-slate-200 p-3 bg-slate-50/40">
                    {ticketMessages.length === 0 ? (
                      <div className="text-center text-xs text-slate-500 py-6">
                        Chưa có tin nhắn hướng dẫn nào. Hãy gửi bước gợi ý đầu tiên (hỗ trợ LaTeX $...$)!
                      </div>
                    ) : (
                      ticketMessages.map((msg) => {
                        const isMine = msg.senderId === uid;
                        return (
                          <div
                            key={msg.id}
                            className={`rounded-xl border p-3 text-xs space-y-1 ${
                              isMine
                                ? "border-blue-200 bg-blue-50/70 ml-6"
                                : "border-slate-200 bg-white mr-6"
                            }`}
                          >
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="font-extrabold text-slate-900">
                                {msg.senderName}{" "}
                                <span className="font-semibold text-blue-700">
                                  (
                                  {msg.senderRole === "teacher"
                                    ? "Giáo viên"
                                    : msg.senderRole === "helper"
                                      ? "Người hỗ trợ"
                                      : "Người hỏi"}
                                  )
                                </span>
                              </span>
                            </div>
                            <div className="text-slate-800 leading-relaxed">
                              <MathRenderer text={msg.content} />
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  {activeTicket.status !== "resolved" && (
                    <form onSubmit={handleSendChat} className="space-y-2 text-xs">
                      <MathToolbar
                        compact
                        value={chatInput}
                        onInsert={(nextVal) => setChatInput(nextVal)}
                      />
                      {activeTicket.requesterId !== uid && (
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span className="font-semibold text-slate-500">Mẫu gợi ý Socratic:</span>
                          <button
                            type="button"
                            onClick={() =>
                              setChatInput(
                                "Bước 1 — Nhận diện dạng toán: Em xác định điều kiện xác định của bài này trước nhé. ",
                              )
                            }
                            className="rounded-md border border-slate-200 px-2 py-0.5 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                          >
                            1. Điều kiện / Nhận diện
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setChatInput(
                                "Bước 2 — Công thức gợi ý: Em thử áp dụng công thức sau rồi tính tiếp ra kết quả xem sao: ",
                              )
                            }
                            className="rounded-md border border-slate-200 px-2 py-0.5 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                          >
                            2. Gợi ý công thức
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setChatInput(
                                "Bước 3 — Kiểm tra bẫy: Em đối chiếu lại nghiệm với điều kiện ban đầu để tránh chọn nhầm đáp án nhé!",
                              )
                            }
                            className="rounded-md border border-slate-200 px-2 py-0.5 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                          >
                            3. Chốt bẫy thường gặp
                          </button>
                        </div>
                      )}
                      <div className="flex gap-2">
                        <input
                          value={chatInput}
                          onChange={(e) => setChatInput(e.target.value)}
                          placeholder="Nhập hướng dẫn giải hoặc câu hỏi tiếp theo (hỗ trợ LaTeX $...$)..."
                          className="flex-1 rounded-xl border border-slate-300 px-3 py-2.5"
                        />
                        <button
                          type="submit"
                          className="inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-4 py-2.5 font-extrabold text-white hover:bg-blue-800 cursor-pointer"
                        >
                          <Send className="h-3.5 w-3.5" />
                          <span>Gửi</span>
                        </button>
                      </div>
                    </form>
                  )}
                </>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
};
