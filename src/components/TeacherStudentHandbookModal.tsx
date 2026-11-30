import React, { useMemo, useState } from "react";
import {
  BookOpen,
  CheckCircle2,
  ClipboardList,
  ExternalLink,
  FileText,
  FolderKanban,
  GraduationCap,
  HeartHandshake,
  Layers,
  Printer,
  Search,
  ShieldCheck,
  Sparkles,
  Users,
  Video,
  X,
} from "lucide-react";

export interface TeacherStudentHandbookModalProps {
  open: boolean;
  initialRole?: "teacher" | "student";
  onClose: () => void;
  onJumpToTab?: (tab: "overview" | "studio" | "classrooms" | "arena" | "vault_help" | "vnedu_parent") => void;
}

interface HandbookSection {
  id: string;
  role: "teacher" | "student";
  badge: string;
  title: string;
  summary: string;
  steps: string[];
  proTip?: string;
  quickTab?: "overview" | "studio" | "classrooms" | "arena" | "vault_help" | "vnedu_parent";
  quickTabLabel?: string;
}

const HANDBOOK_SECTIONS: HandbookSection[] = [
  {
    id: "gv-1-workspace",
    role: "teacher",
    badge: "Bước 1 · Bảo mật",
    title: "Kết nối Google Workspace 1 chạm (OAuth chuẩn trong RAM)",
    summary:
      "Mở khóa đồng bộ Google Classroom, Google Docs, Google Slides, Google Forms, Google Sheets, Google Drive và Google Meet ngay trên trình duyệt.",
    steps: [
      "Vào tab 'Lớp & Chấm bài' → 'Lớp Live & Workspace' hoặc mở 'Xưởng Đề' và bấm 'Kết nối Google Workspace'.",
      "Đăng nhập bằng tài khoản Gmail giảng dạy của Thầy/Cô và tích chọn quyền truy cập Classroom / Drive / Docs / Forms / Meet.",
      "Mã truy cập (Access Token) chỉ lưu tạm trên RAM của phiên trình duyệt — tự xóa sạch khi đăng xuất, tuyệt đối không lưu lộ mật khẩu lên server.",
      "Mọi thao tác tạo file, phát đề hay ghi điểm lên Google Workspace đều có hộp thoại Xác nhận (Confirmation) hiển thị rõ số lượng mục ảnh hưởng trước khi chạy.",
    ],
    proTip:
      "Nếu Google hiện màn hình cảnh báo ứng dụng chưa xác minh thương mại trong nội bộ thử nghiệm, bấm 'Nâng cao (Advanced)' → 'Đi tới Toán Khai Sáng'.",
    quickTab: "classrooms",
    quickTabLabel: "Mở Lớp & Workspace",
  },
  {
    id: "gv-2-classroom",
    role: "teacher",
    badge: "Bước 2 · Lớp thật",
    title: "Tạo lớp học hoặc Nhập lớp thật từ Google Classroom",
    summary:
      "Đưa toàn bộ sĩ số lớp thực tế tại trường vào Toán Khai Sáng chỉ trong 10 giây, không cần chờ từng em tự gõ mã.",
    steps: [
      "Tại tab 'Lớp & Chấm bài', bấm 'Nhập từ Google Classroom' để tải danh sách các lớp Thầy/Cô đang dạy trên Classroom.",
      "Chọn lớp cần đồng bộ (VD: 12A1 Toán), kiểm tra số học sinh và email phụ huynh (nếu trường bật Guardian Links), sau đó xác nhận nhập lớp.",
      "Hệ thống tự tạo lớp tương ứng trên Toán Khai Sáng, đồng bộ danh sách học sinh, giữ liên kết Course ID để chia sẻ bài và trả điểm về sau.",
      "Thầy/Cô có thể bấm tạo kèm Thư mục lớp trên Google Drive ('Toán Khai Sáng / Tên lớp') để lưu đề và bảng điểm gọn gàng.",
    ],
    proTip:
      "Với lớp dạy thêm hoặc học sinh chưa có tài khoản Classroom, Thầy/Cô vẫn dùng 'Tạo lớp học mới' để nhận Mã mời (VD: KS12A4B9) gửi qua Zalo nhóm lớp.",
    quickTab: "classrooms",
    quickTabLabel: "Quản lý Lớp học",
  },
  {
    id: "gv-3-bgd-matrix",
    role: "teacher",
    badge: "Bước 3 · Chuẩn BGD 2025–2026",
    title: "Soạn đề thi chuẩn 3 phần Bộ GD&ĐT (Ma trận 12 – 4 – 6)",
    summary:
      "Tự động căn chuẩn cấu trúc 22 câu / 10 điểm theo Quy chế thi Tốt nghiệp THPT & ĐGNL mới nhất của Bộ GD&ĐT.",
    steps: [
      "Phần I (12 câu · 3,0 điểm): Trắc nghiệm nhiều lựa chọn A, B, C, D — mỗi câu đúng tính 0,25 điểm.",
      "Phần II (4 câu · 4,0 điểm): Trắc nghiệm Đúng/Sai gồm 4 mệnh đề a, b, c, d. Hệ thống tự áp dụng thang lũy tiến BGD: đúng 1 ý = 0,1đ · 2 ý = 0,25đ · 3 ý = 0,5đ · cả 4 ý = 1,0đ.",
      "Phần III (6 câu · 3,0 điểm): Trắc nghiệm Trả lời ngắn điền đáp số số học (VD: -17 hoặc 2.5) — mỗi câu đúng 0,5 điểm.",
      "Trong 'Xưởng Đề', dùng thanh 'Ma trận Chuẩn BGD 12–4–6' để theo dõi tiến độ từng phần hoặc bấm 'Tự động chọn đủ khung 12–4–6' từ Kho Tư Liệu, sau đó dùng AI Remix biến đổi tham số để chống học vẹt.",
    ],
    proTip:
      "Luôn điền 'Lời giải Chuẩn hóa 4 bước' cho câu hỏi mới và bấm 'Phê duyệt vào Kho Chuẩn' để AI chấm bài bám sát đúng phương pháp giảng dạy của Thầy/Cô.",
    quickTab: "studio",
    quickTabLabel: "Mở Xưởng Đề BGD",
  },
  {
    id: "gv-4-docs-forms",
    role: "teacher",
    badge: "Bước 4 · Docs / Drive / Forms",
    title: "Nhập câu hỏi từ Google Docs & Xuất đề ra Docs / Forms / Word / PDF",
    summary:
      "Tận dụng kho đề Word/Google Docs sẵn có của Thầy/Cô để đưa nhanh vào ngân hàng câu hỏi chuẩn hóa LaTeX.",
    steps: [
      "Nhập từ Google Docs: Bấm 'Nhập từ Google Docs' trong Xưởng Đề → chọn file Docs gần đây trên Drive (hoặc dán Document ID).",
      "Trình phân tích thông minh tự nhận diện 'Câu 1:', phương án A/B/C/D, mệnh đề a)/b)/c)/d), 'Đáp án:' và 'Lời giải:' để Thầy/Cô xem trước trước khi nạp vào Giỏ đề.",
      "Xuất bản đa định dạng: Sau khi đóng gói đề, Thầy/Cô có thể xuất thành Google Docs (lưu gọn vào thư mục 'Toán Khai Sáng / Kho Đề' trên Drive), tạo Google Forms Quiz tự chấm, tải file Word (.doc) hoặc In PDF A4.",
    ],
    proTip:
      "Khi soạn trên Google Docs để nhập tự động chuẩn xác nhất, hãy bắt đầu mỗi câu bằng 'Câu 1.', 'Câu 2.' và kết thúc đáp án bằng dòng 'Đáp án: A' hoặc 'Đáp số: 12.5'.",
    quickTab: "studio",
    quickTabLabel: "Nhập/Xuất Docs & Forms",
  },
  {
    id: "gv-5-individual-share",
    role: "teacher",
    badge: "Bước 5 · Giao bài cá nhân hóa",
    title: "Phát đề & Học liệu cho Toàn lớp hoặc Từng học sinh cụ thể",
    summary:
      "Phân hóa giảng dạy ngay trên cả Toán Khai Sáng và Google Classroom theo năng lực từng em.",
    steps: [
      "Kênh 1 (Phòng thi Toán Khai Sáng): Chọn nhóm đối tượng ('Toàn lớp', 'Chính khóa', 'Bù lỗ hổng', 'Bứt phá 9+') để phát bài kiểm tra tương tác có AI gợi ý & bảng nháp.",
      "Kênh 2 (Google Classroom): Bấm 'Phát lên Google Classroom', chọn chế độ 'Cả lớp (ALL_STUDENTS)' hoặc 'Chọn từng học sinh (INDIVIDUAL_STUDENTS)' rồi tích tên các em cần giao đề ôn bù / bồi dưỡng.",
      "Tương tự với Kho Thư viện/Học liệu: trong tab 'Danh sách & Phụ huynh' hoặc 'Bài giao', Thầy/Cô có thể chia sẻ link Google Docs/Slides bài giảng riêng cho nhóm em cần kèm thêm.",
    ],
    quickTab: "classrooms",
    quickTabLabel: "Giao bài theo học sinh",
  },
  {
    id: "gv-6-grading-pushback",
    role: "teacher",
    badge: "Bước 6 · Chấm & Trả điểm",
    title: "Chấm bài Hybrid AI + Chấm liên hoàn & Đẩy điểm về Google Classroom / Sheets",
    summary:
      "Giảm 80% thời gian chấm bài nhưng vẫn giữ quyền chốt điểm và nhận xét sư phạm của Giáo viên.",
    steps: [
      "Vào tab 'Lớp & Chấm bài' → 'Bài nộp & Chấm điểm', bật 'Chấm liên hoàn' để xử lý nhanh từng bài đang chờ thầy duyệt.",
      "Xem điểm máy chấm tự động (đặc biệt phần Đúng/Sai lũy tiến), xem nhận xét AI gợi ý theo Đáp án Chuẩn, chỉnh điểm cuối và bấm 'Chốt điểm'.",
      "Đồng bộ ngược về Google Classroom: Chọn bài tập đã phát từ Toán Khai Sáng, kiểm tra bảng ghép tên/email học sinh và xác nhận để đẩy điểm + trả bài (Return) hàng loạt về sổ điểm Classroom.",
      "Xuất Bảng điểm Google Sheets: Tạo ngay file bảng tính tổng hợp điểm toàn lớp lưu trên Drive để báo cáo tổ bộ môn hoặc phụ huynh.",
    ],
    proTip:
      "Lưu ý API Google Classroom: chỉ những bài tập được phát trực tiếp từ Toán Khai Sáng (gắn cờ App-linked) mới cho phép ứng dụng ghi điểm ngược tự động; bài tạo thủ công ngoài Classroom chỉ đọc hoặc xuất ra Google Sheets.",
    quickTab: "classrooms",
    quickTabLabel: "Chấm & Trả điểm",
  },
  {
    id: "gv-7-live-vnedu",
    role: "teacher",
    badge: "Bước 7 · Lớp Live & VnEdu",
    title: "Lớp học trực tuyến Meet / Zoom / Livestream & Sổ Liên Lạc Phụ huynh",
    summary:
      "Tích hợp dạy trực tuyến, điểm danh và liên lạc gia đình không cần thuê đầu số SMS OTP tốn kém.",
    steps: [
      "Trong 'Lớp Live & Workspace', Thầy/Cô tạo nhanh phòng Google Meet + sự kiện Google Calendar (tự mời email học sinh) hoặc dán link Zoom / YouTube Livestream cố định của lớp.",
      "Dùng 'Tạo nhanh Báo cáo Cả lớp' để sinh phiếu học tập cá nhân cho từng em và sao chép danh sách link gửi qua Zalo nhóm hoặc gửi Email.",
      "Mở tab 'Sổ Liên Lạc' (VnEdu Connect) để duyệt đơn xin nghỉ học online của phụ huynh, cập nhật nhận xét tuần và tạo mã VietQR học phí minh bạch.",
    ],
    quickTab: "vnedu_parent",
    quickTabLabel: "Mở Sổ Liên Lạc",
  },
  {
    id: "gv-8-automation",
    role: "teacher",
    badge: "Bước 8 · Không Giấy Tờ",
    title: "Giáo án CV 5512 AI, Sổ điểm số TT 70/89, Báo cáo BGH & Chia sẻ QR 1 chạm",
    summary:
      "Tự động hóa trọn bộ hồ sơ sổ sách, giáo án và nhân bản tài nguyên giữa các giáo viên trong Tổ chuyên môn.",
    steps: [
      "Trong 'Xưởng Đề', chuyển sang tab 'Giáo Án CV 5512 (Phụ lục IV) & Slide' để AI soạn đủ 4 hoạt động + 3 câu khởi động trong 30 giây, xuất thẳng Google Docs / Slides và chuyển thành Đề 15 phút.",
      "Trong 'Lớp & Chấm bài' → 'Sổ Điểm Số & Báo Cáo BGH', xem bảng điểm Học bạ số chuẩn Thông tư 22/27/70/89 (có đánh dấu tiến bộ cá nhân IEP), xuất Google Sheets hoặc nhờ AI viết Báo cáo Tổ chuyên môn / BGH / Họp Phụ huynh.",
      "Bấm 'Chia sẻ (QR Nhân bản)' ở Giáo án hoặc Đề thi để tạo mã QR và link ?share=... gửi nhóm Zalo Tổ chuyên môn — đồng nghiệp chỉ cần 1 chạm để nhân bản về Studio riêng.",
    ],
    proTip:
      "AI soạn giáo án và báo cáo sử dụng bộ nhớ đệm SHA-256 trên Edge giúp phản hồi tức thì ở các chủ đề phổ biến mà không tốn hạn mức.",
    quickTab: "studio",
    quickTabLabel: "Mở Giáo án 5512",
  },
  // STUDENT & PARENT SECTIONS
  {
    id: "hs-1-join",
    role: "student",
    badge: "Bước 1 · Bắt đầu",
    title: "Đăng nhập Gmail (Zero-OTP) & Vào lớp học của Thầy/Cô",
    summary:
      "Vào học nhanh miễn phí bằng tài khoản Google, đồng bộ tiến độ trên cả điện thoại và máy tính.",
    steps: [
      "Bấm 'Đăng nhập' ở góc phải màn hình và chọn tài khoản Google/Gmail của em (hoặc Phụ huynh).",
      "Nếu Thầy/Cô cấp Mã mời (VD: KS12A4B9), mở tab 'Lớp học', nhập Mã mời vào ô 'Tham gia lớp bằng Mã mời' và điền thông tin liên hệ Phụ huynh (tùy chọn).",
      "Nếu lớp dùng Google Classroom, em chỉ cần mở bài tập Thầy/Cô đăng trên Classroom để vào thẳng phòng thi Toán Khai Sáng.",
    ],
    quickTab: "classrooms",
    quickTabLabel: "Vào Lớp học",
  },
  {
    id: "hs-2-cbt-room",
    role: "student",
    badge: "Bước 2 · Phòng thi chuẩn",
    title: "Làm bài thi trong Phòng thi CBT (Bảng nháp, Máy tính & 3 chế độ luyện)",
    summary:
      "Rèn bản lĩnh phòng thi thật với công thức LaTeX sắc nét và công cụ hỗ trợ ngay trên màn hình.",
    steps: [
      "Chọn chế độ 'Vừa học vừa chill' để làm từng câu, kiểm tra đáp án và xem lời giải 4 bước ngay lập tức.",
      "Chọn chế độ 'Học thi nghiêm túc' để bấm giờ 90 phút chuẩn BGD (12 câu TN · 4 câu Đúng/Sai · 6 câu Trả lời ngắn), chỉ xem điểm sau khi nộp bài.",
      "Trong lúc làm bài, em có thể mở Bảng nháp vẽ hình ngay trên màn hình, dùng Máy tính cầm tay tích hợp hoặc đánh dấu cờ xem lại câu khó.",
    ],
    quickTab: "arena",
    quickTabLabel: "Vào Phòng thi",
  },
  {
    id: "hs-3-ai-peer",
    role: "student",
    badge: "Bước 3 · Hỏi bài 1-1",
    title: "Gia sư AI Socratic 4 bước & Cộng đồng Kèm cặp 1-1",
    summary:
      "Không chỉ chép đáp án — hiểu rõ bản chất và tránh bẫy phòng thi.",
    steps: [
      "Sau khi làm một câu hỏi, bấm 'Hỏi Gia sư AI' để AI gợi mở từng bước theo phương pháp Socratic dựa trên lời giải chuẩn.",
      "Nếu vẫn còn vướng, bấm 'Nhờ bạn giỏi / Thầy giải' để mở phiếu hỗ trợ trong tab 'Thư viện & Hỏi bài', trao đổi trực tiếp với bạn học hoặc thầy cô.",
    ],
    quickTab: "vault_help",
    quickTabLabel: "Mở Phòng Hỏi bài",
  },
  {
    id: "hs-4-spaced-vault",
    role: "student",
    badge: "Bước 4 · Ghi nhớ lâu",
    title: "Thư viện Cá nhân & Lịch ôn tập giãn cách 1 · 3 · 7 · 14 · 30 ngày",
    summary:
      "Hệ thống tự nhắc đúng những câu em hay sai vào thời điểm vàng trước khi quên.",
    steps: [
      "Bấm biểu tượng Lưu ở bất kỳ câu hỏi hay hoặc câu làm sai nào để đưa vào Thư viện riêng.",
      "Mỗi ngày mở Trang chủ hoặc tab 'Thư viện & Hỏi bài', hoàn thành các câu đến hạn ôn tập và bấm xác nhận mức độ nhớ để nâng chu kỳ lên 3 → 7 → 14 → 30 ngày.",
    ],
    quickTab: "vault_help",
    quickTabLabel: "Mở Thư viện riêng",
  },
  {
    id: "hs-5-vnedu-parent",
    role: "student",
    badge: "Bước 5 · Dành cho Phụ huynh",
    title: "Sổ Liên Lạc Điện Tử K-12, Xin nghỉ học & Phản hồi 2 chiều",
    summary:
      "Phụ huynh theo dõi sát sao điểm số, chuyên cần, nhận xét giáo viên và đóng học phí minh bạch.",
    steps: [
      "Mở tab 'Sổ Liên Lạc' để xem bảng điểm trung bình, chuyên cần từng môn của con (hỗ trợ đầy đủ Tiểu học, THCS, THPT).",
      "Xem kỹ năng còn yếu của con và bấm 'Luyện bù ngay' để hệ thống mở bộ 5 câu đúng chủ đề yếu cho con làm tức thì.",
      "Gửi đơn xin nghỉ phép trực tuyến cho Giáo viên chủ nhiệm hoặc quét mã VietQR minh bạch khi cần đóng học phí/quỹ lớp.",
    ],
    quickTab: "vnedu_parent",
    quickTabLabel: "Xem Sổ Liên Lạc",
  },
];

export const TeacherStudentHandbookModal: React.FC<TeacherStudentHandbookModalProps> = ({
  open,
  initialRole = "teacher",
  onClose,
  onJumpToTab,
}) => {
  const [activeRole, setActiveRole] = useState<"teacher" | "student">(initialRole);
  const [searchKw, setSearchKw] = useState("");

  React.useEffect(() => {
    if (open) {
      setActiveRole(initialRole);
    }
  }, [open, initialRole]);

  const filteredSections = useMemo(() => {
    const kw = searchKw.trim().toLowerCase();
    return HANDBOOK_SECTIONS.filter((sec) => {
      if (sec.role !== activeRole) return false;
      if (!kw) return true;
      return (
        sec.title.toLowerCase().includes(kw) ||
        sec.summary.toLowerCase().includes(kw) ||
        sec.steps.some((s) => s.toLowerCase().includes(kw))
      );
    });
  }, [activeRole, searchKw]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-5 print:static print:bg-white print:p-0"
      role="dialog"
      aria-modal="true"
      aria-label="Cẩm nang Hướng dẫn Sử dụng Giáo viên & Học sinh"
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl print:max-h-none print:border-0 print:shadow-none">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 px-5 py-4 print:border-slate-300">
          <div className="flex items-center gap-2.5">
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-blue-700 text-white print:hidden">
              <BookOpen className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-slate-100">
                Cẩm Nang Hướng Dẫn Chi Tiết · Toán Khai Sáng &amp; Google Workspace
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Quy trình chuẩn dành cho Giáo viên, Học sinh &amp; Phụ huynh (Chuẩn Bộ GD&amp;ĐT 2025–2026)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 print:hidden">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5 text-blue-600" />
              <span>In / Lưu PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Đóng cẩm nang"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Role Switcher + Search */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 px-5 py-3 print:hidden">
          <div className="inline-flex rounded-xl bg-slate-200/80 dark:bg-slate-800 p-1 text-xs">
            <button
              type="button"
              onClick={() => setActiveRole("teacher")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 font-extrabold transition cursor-pointer ${
                activeRole === "teacher"
                  ? "bg-blue-700 text-white shadow-xs"
                  : "text-slate-700 dark:text-slate-300 hover:text-slate-900"
              }`}
            >
              <GraduationCap className="h-3.5 w-3.5" />
              <span>Cẩm nang Giáo viên (8 bước)</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveRole("student")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 font-extrabold transition cursor-pointer ${
                activeRole === "student"
                  ? "bg-emerald-600 text-white shadow-xs"
                  : "text-slate-700 dark:text-slate-300 hover:text-slate-900"
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              <span>Cẩm nang Học sinh &amp; Phụ huynh (5 bước)</span>
            </button>
          </div>

          <div className="relative flex-1 min-w-[210px] max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              value={searchKw}
              onChange={(e) => setSearchKw(e.target.value)}
              placeholder="Tìm nhanh: Classroom, 12-4-6, Docs, Zalo..."
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-8 pr-3 py-1.5 text-xs focus:border-blue-600 focus:outline-none"
            />
          </div>
        </div>

        {/* Summary Quick Cards */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {activeRole === "teacher" ? (
            <div className="grid gap-2.5 sm:grid-cols-3 rounded-2xl border border-blue-200 dark:border-blue-900 bg-blue-50/60 dark:bg-blue-950/30 p-3.5">
              <div className="flex items-start gap-2">
                <ClipboardList className="h-4 w-4 text-blue-700 shrink-0 mt-0.5" />
                <div>
                  <div className="font-extrabold text-slate-900 dark:text-slate-100">
                    Ma trận BGD 2025–2026
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-300">
                    12 TN (3đ) + 4 Đ/S lũy tiến (4đ) + 6 TL ngắn (3đ) = 10 điểm chuẩn.
                  </div>
                </div>
              </div>
              <div className="flex items-start gap-2">
                <FolderKanban className="h-4 w-4 text-indigo-700 shrink-0 mt-0.5" />
                <div>
                  <div className="font-extrabold text-slate-900 dark:text-slate-100">
                    Đồng bộ 2 chiều Classroom
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-300">
                    Nhập sĩ số lớp thật, phát đề theo từng em &amp; trả điểm trực tiếp.
                  </div>
                </div>
              </div>
              <div className="flex items-start gap-2">
                <ShieldCheck className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />
                <div>
                  <div className="font-extrabold text-slate-900 dark:text-slate-100">
                    An toàn &amp; Kiểm soát
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-300">
                    Mọi thao tác ghi Google Workspace đều hỏi xác nhận trước khi thực thi.
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="grid gap-2.5 sm:grid-cols-3 rounded-2xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/60 dark:bg-emerald-950/30 p-3.5">
              <div className="flex items-start gap-2">
                <Sparkles className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />
                <div>
                  <div className="font-extrabold text-slate-900 dark:text-slate-100">
                    Học thông minh Zero-OTP
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-300">
                    Đăng nhập bằng Gmail miễn phí, không lộ mật khẩu, vào lớp bằng 1 mã mời.
                  </div>
                </div>
              </div>
              <div className="flex items-start gap-2">
                <Layers className="h-4 w-4 text-blue-700 shrink-0 mt-0.5" />
                <div>
                  <div className="font-extrabold text-slate-900 dark:text-slate-100">
                    Ôn giãn cách 1·3·7·14·30 ngày
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-300">
                    Tự lưu câu sai và nhắc ôn tập đúng nhịp quên sinh học.
                  </div>
                </div>
              </div>
              <div className="flex items-start gap-2">
                <HeartHandshake className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-extrabold text-slate-900 dark:text-slate-100">
                    Gia đình đồng hành
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-300">
                    Phụ huynh xem điểm, luyện bù cùng con và phản hồi GV 1 chạm.
                  </div>
                </div>
              </div>
            </div>
          )}

          {filteredSections.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 p-8 text-center text-slate-500">
              Không tìm thấy mục nào khớp từ khóa "{searchKw}". Hãy thử từ khóa khác.
            </div>
          ) : (
            <div className="space-y-3.5">
              {filteredSections.map((sec) => (
                <article
                  key={sec.id}
                  className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/90 p-4 space-y-2.5 break-inside-avoid"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded-lg px-2.5 py-0.5 text-[11px] font-extrabold ${
                          sec.role === "teacher"
                            ? "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200"
                            : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
                        }`}
                      >
                        {sec.badge}
                      </span>
                      <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                        {sec.title}
                      </h3>
                    </div>

                    {sec.quickTab && onJumpToTab && (
                      <button
                        type="button"
                        onClick={() => {
                          onJumpToTab(sec.quickTab!);
                          onClose();
                        }}
                        className="print:hidden inline-flex items-center gap-1 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 px-2.5 py-1 text-[11px] font-extrabold text-blue-700 dark:text-blue-300 hover:bg-blue-100 cursor-pointer"
                      >
                        <span>{sec.quickTabLabel || "Mở ngay"}</span>
                        <ExternalLink className="h-3 w-3" />
                      </button>
                    )}
                  </div>

                  <p className="text-slate-600 dark:text-slate-300 leading-relaxed font-medium">
                    {sec.summary}
                  </p>

                  <ol className="space-y-1.5 pl-1">
                    {sec.steps.map((step, i) => (
                      <li
                        key={i}
                        className="flex items-start gap-2 text-slate-700 dark:text-slate-200 leading-relaxed"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0 mt-0.5" />
                        <span>{step}</span>
                      </li>
                    ))}
                  </ol>

                  {sec.proTip && (
                    <div className="rounded-xl border border-amber-200 dark:border-amber-800/80 bg-amber-50/70 dark:bg-amber-950/30 px-3 py-2 text-[11px] text-amber-900 dark:text-amber-200">
                      <strong className="font-extrabold">Mẹo thực chiến: </strong>
                      {sec.proTip}
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}

          {/* Reference Table for Part II Progressive Scoring */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-4 space-y-2">
            <div className="flex items-center gap-2 font-extrabold text-slate-900 dark:text-slate-100">
              <FileText className="h-4 w-4 text-blue-700" />
              <span>Bảng quy đổi điểm Phần II Đúng/Sai chuẩn Bộ GD&amp;ĐT (Áp dụng tự động toàn hệ thống)</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center font-mono text-[11px]">
              {[
                { label: "0 ý đúng", pts: "0,00 điểm" },
                { label: "1 ý đúng", pts: "0,10 điểm" },
                { label: "2 ý đúng", pts: "0,25 điểm" },
                { label: "3 ý đúng", pts: "0,50 điểm" },
                { label: "4 ý đúng", pts: "1,00 điểm" },
              ].map((cell) => (
                <div
                  key={cell.label}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2"
                >
                  <div className="text-slate-500">{cell.label}</div>
                  <div className="font-extrabold text-blue-700 dark:text-blue-400 mt-0.5">
                    {cell.pts}
                  </div>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-4 pt-1 text-[11px] text-slate-600 dark:text-slate-400">
              <span className="inline-flex items-center gap-1">
                <Video className="h-3.5 w-3.5 text-emerald-600" />
                Hỗ trợ Meet / Zoom / YouTube Live
              </span>
              <span>·</span>
              <span>Đồng bộ Google Classroom, Drive, Docs, Slides, Forms, Sheets</span>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-200 dark:border-slate-800 px-5 py-3 text-xs print:hidden">
          <span className="text-slate-500">
            Cẩm nang luôn mở được từ thanh đầu trang, Xưởng Đề và Lớp học.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-slate-900 dark:bg-blue-700 px-4 py-1.5 font-extrabold text-white hover:bg-slate-800 cursor-pointer"
          >
            Đã hiểu, đóng cẩm nang
          </button>
        </div>
      </div>
    </div>
  );
};
