# Gói Tích Hợp Toàn Diện `vnEdu Connect 5.0★ Clone` (`com.vnptit.vnedu.parent`) Vào `toankhaisang.app`

Bộ đóng gói này tái tạo trọn vẹn **8 màn hình giao diện & luồng nghiệp vụ của ứng dụng `vnEdu Connect` (`com.vnptit.vnedu.parent` v4.3.6 — VNPT Group)**, đồng thời **khắc phục triệt để 6 lỗi thiết kế khiến bản gốc chỉ đạt `2.2 ★`** và **đồng bộ 2 chiều trực tiếp với gói `toankhaisang-azota-lms-package` + `toankhaisang-vinatest-package`**.

---

## 1. Cấu Trúc 5 File Trong Thư Mục `toankhaisang-vnedu-parent-package/`

| Tên file | Vai trò & Nội dung kỹ thuật |
|---|---|
| **`vnedu-parent-types.ts`** | Toàn bộ TypeScript Interfaces chuẩn hóa cho 4 cấp học (`high`, `middle`, `primary`, `preschool`), Hồ sơ đa con (`LinkedChildProfile`), Sổ điểm & đánh giá sao (`SubjectGradeRecord`), Tin nhắn OTT/SMS/AI có khóa chống trùng lặp (`SchoolInboxMessage`), Điểm danh & Thời khóa biểu (`DailyAttendanceAndTimetable`), Đơn xin nghỉ phép (`LeaveRequestTicket`), Hóa đơn học phí VietQR (`TuitionInvoice`), Phiếu bé ngoan (`GoodChildWeeklyAward`), Thực đơn dinh dưỡng 3 bữa (`DailyNutritionMenu`), Sổ theo dõi chiều cao/cân nặng BMI chuẩn WHO (`PhysicalGrowthRecord`), Đơn dặn thuốc (`MedicineInstructionTicket`) và Đăng ký đón trả trẻ (`PickupDropoffRegistration`). |
| **`vnedu-parent-seed-data.json`** | **Kho Local Data chạy Offline 100% ngay khi mở ứng dụng**: Chứa sẵn 4 hồ sơ con ở cả 4 cấp học (**THPT Lớp 12A** `Nguyễn Minh Khôi` `HS12A01` khớp trực tiếp với Lớp `12A` `#ryo9xp` của gói Azota LMS; **THCS Lớp 6A5** `Nguyễn Văn Minh`; **Tiểu học Lớp 2A3** `Nguyễn Ngọc Anh`; **Mầm non Lớp Lá 1** `Nguyễn Phương Anh`), đầy đủ bảng điểm, tin nhắn OTT/SMS, thời khóa biểu, hóa đơn học phí VietQR, phiếu bé ngoan, thực đơn và bảng BMI WHO. |
| **`vnedu-parent-engine.ts`** | Bộ Engine xử lý Local Data (`loadVnEduParentLocalDatabase`, `saveVnEduParentLocalDatabase`), Cầu nối đồng bộ điểm tự động từ Azota LMS (`syncParentDataWithAzotaLocalDb`), Chống spam thông báo trùng lặp (`pushDedupedInboxMessage`), Liên kết thêm con 1 chạm bằng Mã Học Sinh + Mã Lớp (`linkNewChildByStudentCode`), Tạo mã VietQR động Napas 247 (`buildTuitionVietQrImageUrl`), Xuất biên lai học phí PDF (`openPrintableTuitionReceiptWindow`) và Phân loại thể chất chuẩn WHO (`classifyChildGrowthWho`). |
| **`VnEduParentConnectPortal.tsx`** | Giao diện React + Tailwind CSS hoàn chỉnh tái tạo 100% 8 màn hình của `vnEdu Connect` với khả năng tự động chuyển đổi giao diện giữa **Theme Xanh Dương (K-12)** và **Theme Vàng Cam Hươu Cao Cổ (Mầm non)**, kèm **Trợ lý AI Phụ huynh nổi (`Floating Chatbot Robot`)**. |
| **`README_PROMPT_AISTUDIO.md`** | Hướng dẫn cài đặt, cơ chế đồng bộ Local Data và Master Prompt cho Google AI Studio. |

---

## 2. Cơ Chế Đồng Bộ Tự Động Giữa `Azota Teacher LMS` ⇄ `vnEdu Connect Parent Portal`

1. Khi học sinh nộp bài kiểm tra trong **`AzotaTeacherClassroomLMS`** (khóa LocalStorage `toankhaisang_azota_lms_local_db_v1`), hàm `syncParentDataWithAzotaLocalDb()` trong `vnedu-parent-engine.ts` sẽ **tự động đọc bài nộp mới của học sinh (`HS12A01`, `HS12A02`...)** để:
   - Cập nhật ngay cột điểm thường xuyên và điểm trung bình môn Toán trong **Sổ liên lạc điện tử (`Kết quả học tập`)**.
   - Bắn ngay 1 thông báo **`OTT`** vào mục **`Tin nhắn đến`** của Phụ huynh (có khóa `idempotencyKey` đảm bảo không bao giờ bắn trùng 2–3 lần).
2. Khi Phụ huynh xem **Sổ liên lạc điện tử** và thấy con có chuyên đề yếu (`weakMicroSkills`, ví dụ *"Cực trị hàm hợp"*), Phụ huynh chỉ cần bấm nút **`"⚡ Cho con luyện bù ngay"`** — hệ thống sẽ gọi callback `onOpenPracticeExamForChild` để mở ngay bài luyện tập tương ứng bên phòng thi!

---

## 3. Master Prompt Dành Cho Google AI Studio (Copy-Paste Nguyên Văn)

```text
Tôi vừa tải lên bộ file từ gói `toankhaisang-vnedu-parent-package` (gồm `vnedu-parent-types.ts`, `vnedu-parent-seed-data.json`, `vnedu-parent-engine.ts`, và `VnEduParentConnectPortal.tsx`) — bản clone nâng cấp 5.0★ của ứng dụng `vnEdu Connect` (`com.vnptit.vnedu.parent`).

Hãy tích hợp phân hệ Phụ huynh này vào dự án web `toankhaisang.app` hiện tại của tôi theo nguyên tắc ZERO-CONFLICT, kết nối liền mạch với phân hệ Giáo viên (`AzotaTeacherClassroomLMS`) và Phòng luyện đề Học sinh (`VinaTestArenaModule`) để hoàn thiện Hệ sinh thái Giáo dục 3 Vai trò (Học sinh - Giáo viên - Phụ huynh):

1. KẾT NỐI VÀO MENU ĐIỀU HƯỚNG CHÍNH & ĐỒNG BỘ TÀI KHOẢN:
   - Đặt bộ file vào thư mục module (ví dụ `src/modules/vnedu-parent/` hoặc `components/vnedu-parent/`).
   - Thêm mục menu nổi bật trên thanh điều hướng của `toankhaisang.app`: "👨‍👩‍👧 Sổ Liên Lạc Phụ Huynh (vnEdu Connect)" để mở `<VnEduParentConnectPortal currentUser={currentUser} />`.
   - Khi phụ huynh bấm nút "⚡ Cho con luyện bù ngay" hoặc "🎯 Giao con ôn tập ngay" trong `<VnEduParentConnectPortal />`, sử dụng prop `onOpenPracticeExamForChild` để chuyển sang phòng thi của học sinh với đúng đề thi / chuyên đề cần ôn tập.

2. KHỞI TẠO LOCAL DATA & ĐỒNG BỘ 2 CHIỀU VỚI AZOTA LMS (`vnedu-parent-seed-data.json` ⇄ `LocalStorage`):
   - Sử dụng `loadVnEduParentLocalDatabase()` và `syncParentDataWithAzotaLocalDb()` trong `vnedu-parent-engine.ts` để nạp sẵn 4 hồ sơ con ở 4 cấp học (THPT Lớp 12A `HS12A01`, THCS Lớp 6A5, Tiểu học Lớp 2A3, Mầm non Lớp Lá 1) và tự động đồng bộ mọi bài thi mới nộp từ khóa LocalStorage `toankhaisang_azota_lms_local_db_v1` sang Sổ điểm & Hộp thư OTT của Phụ huynh.

3. VẬN HÀNH TRỌN VẸN 8 MÀN HÌNH CHUẨN VNEDU CONNECT 5.0★:
   - (1) Chuyển đổi Đa Hồ Sơ Con (`multi_child_switcher`): Hiển thị danh sách thẻ màu theo từng cấp học (Xanh dương THPT, Cam vàng THCS, Tím Tiểu học, Xanh ngọc Mầm non) + Form liên kết thêm con 1 chạm bằng Mã Học Sinh (`HS12A02`) & Mã Lớp (`ryo9xp`) không tốn phí SMS OTP.
   - (2) Trang chủ Tiện ích (`home_dashboard`): Tự động đổi giao diện theo cấp học (Theme Xanh K-12 vs Theme Vàng Cam Hươu Cao Cổ Mầm non), lưới 5 Tiện ích nổi bật có nhãn `HOT`, Tiện ích yêu thích và nút Trợ lý AI Phụ huynh nổi (`Floating Chatbot Robot`).
   - (3) Sổ liên lạc điện tử & Kết quả học tập (`gradebook`): Thẻ điểm từng môn với thanh tiêu đề xanh lá, huy hiệu sao (`★★★ Hoàn thành tốt`), vòng tròn điểm trung bình môn, nhận xét của giáo viên, nút Infographic `✨ Nhìn lại học kỳ 1` và nút 1 chạm giao bài ôn bù lỗ hổng kiến thức.
   - (4) Tin nhắn đến Nhà trường & Giáo viên (`messages_inbox`): Lọc theo `Tất cả`, `OTT`, `SMS`, `🤖 Gia sư AI báo cáo`, cơ chế chống trùng thông báo `idempotencyKey`, và khung chat trực tiếp với Giáo viên chủ nhiệm.
   - (5) Điểm danh, Thời khóa biểu 7 ngày & Đơn xin nghỉ phép trực tuyến (`attendance_timetable`): Xem giờ vào/ra lớp, lịch học chi tiết từng tiết, nhận xét cuối ngày và gửi Đơn xin nghỉ phép trực tuyến có xác nhận tức thì.
   - (6) Thanh toán Học phí & Bán trú trực tuyến (`tuition_payment`): Tự động sinh mã VietQR động chuẩn Napas 247 (`buildTuitionVietQrImageUrl`) điền sẵn số tiền và nội dung `HOCPHI [Mã HS]`, kèm nút xuất Biên lai điện tử PDF (`openPrintableTuitionReceiptWindow`).
   - (7 & 8) Phân hệ Đặc biệt Mầm non & Tiểu học Bán trú (`preschool_suite`): Phiếu bé ngoan tuần/tháng (`🏵️`), Thực đơn dinh dưỡng 3 bữa Sáng - Trưa - Phụ chiều kèm tổng Kcal, Bảng theo dõi Chiều cao/Cân nặng/BMI tự động phân loại theo chuẩn WHO (`classifyChildGrowthWho`), Đơn dặn thuốc gửi Y tế trường và Đăng ký đón muộn / Ủy quyền người thân đón trẻ.
```
