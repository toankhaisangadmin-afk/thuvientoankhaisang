# Hướng Dẫn Chi Tiết Cho Google AI Studio: Tích Hợp Phân Hệ Phụ Huynh `vnEdu Connect 5.0★ Clone` (`com.vnptit.vnedu.parent`) Vào `toankhaisang.app` (Kèm Local Data & Đồng Bộ Azota LMS)

- **Phiên bản đóng gói:** `v1.0 — vnEdu Connect 5.0★ Upgraded Standard`
- **Thư mục gói tích hợp:** [`/Users/duyvo/Downloads/thucduong-shop/toankhaisang-vnedu-parent-package/`](file:///Users/duyvo/Downloads/thucduong-shop/toankhaisang-vnedu-parent-package/README_PROMPT_AISTUDIO.md)
- **File nén `.zip` sẵn sàng tải xuống & upload lên AI Studio:** **[toankhaisang-vnedu-parent-package.zip](file:///Users/duyvo/Downloads/thucduong-shop/toankhaisang-vnedu-parent-package.zip)**

---

## 1. Tổng Quan Kiến Trúc & 6 Nâng Cấp Vượt Trội So Với `vnEdu Connect` Bản Gốc (`2.2 ★` → `5.0 ★`)

Từ kết quả phân tích trực tiếp trang Google Play Store (`https://play.google.com/store/apps/details?id=com.vnptit.vnedu.parent&hl=vi`, phiên bản `4.3.6`), 8 ảnh chụp màn hình giao diện gốc và 48.600+ đánh giá của phụ huynh, gói **`toankhaisang-vnedu-parent-package`** tái tạo **100% 8 màn hình cốt lõi** đồng thời nâng cấp **6 điểm nghẽn lớn nhất**:

1. **Xác thực bền vững Zero-OTP Fee (Không tốn 1.000đ/SMS OTP, không tự văng tài khoản):** Lưu phiên bền vững và đồng bộ trực tiếp với Firebase Auth hiện có của `toankhaisang.app`.
2. **Liên kết Hồ sơ Con 1 chạm (`linkNewChildByStudentCode`):** Cho phép phụ huynh nhập **Mã Học Sinh (`HS12A01`, `HS12A02`...)** và **Mã Lớp (`#ryo9xp`)** để tự động liên kết ngay với danh sách học sinh trong gói **Azota Teacher LMS** — khắc phục hoàn toàn lỗi *"Chưa liên kết với học sinh nào"*.
3. **Đồng bộ Điểm số Real-time 2 chiều với Azota LMS (`syncParentDataWithAzotaLocalDb`):** Ngay khi học sinh nộp bài thi bên phân hệ Azota LMS (`toankhaisang_azota_lms_local_db_v1`), bảng điểm môn Toán và hộp thư thông báo OTT của Phụ huynh tự động cập nhật tức thì.
4. **Chống Spam Thông Báo Trùng Lặp (`pushDedupedInboxMessage`):** Mọi thông báo điểm thi, điểm danh, học phí đều đi kèm khóa `idempotencyKey` để không bao giờ bắn trùng 2–3 lần gây phiền phụ huynh.
5. **Cầu nối 1 chạm từ Lỗ hổng kiến thức trên Sổ điểm sang Phòng luyện đề (`weakMicroSkills`):** Khi phụ huynh xem bảng điểm thấy con còn yếu chuyên đề nào (ví dụ *"Cực trị hàm hợp"*), bấm nút **`"⚡ Cho con luyện bù ngay"`** sẽ mở thẳng bài luyện tập tương ứng.
6. **Thanh toán Học phí qua Mã VietQR Động Napas 247 & Xuất Biên Lai PDF (`buildTuitionVietQrImageUrl`, `openPrintableTuitionReceiptWindow`).**

---

## 2. Danh Sách 5 File Trong Gói `toankhaisang-vnedu-parent-package` Cần Upload Lên AI Studio

Bạn mở thư mục [`/Users/duyvo/Downloads/thucduong-shop/toankhaisang-vnedu-parent-package/`](file:///Users/duyvo/Downloads/thucduong-shop/toankhaisang-vnedu-parent-package/) (hoặc giải nén **[toankhaisang-vnedu-parent-package.zip](file:///Users/duyvo/Downloads/thucduong-shop/toankhaisang-vnedu-parent-package.zip)**) và tải các file sau lên Google AI Studio:

1. **[vnedu-parent-types.ts](file:///Users/duyvo/Downloads/thucduong-shop/toankhaisang-vnedu-parent-package/vnedu-parent-types.ts)** — Hệ thống TypeScript Interfaces cho Hồ sơ đa con (THPT, THCS, Tiểu học, Mầm non), Sổ liên lạc điện tử, Tin nhắn OTT/SMS/AI, Điểm danh & Thời khóa biểu, Đơn xin nghỉ phép, Hóa đơn học phí VietQR, Phiếu bé ngoan, Thực đơn 3 bữa, Sổ BMI chuẩn WHO, Đơn dặn thuốc và Đăng ký đón trả trẻ.
2. **[vnedu-parent-seed-data.json](file:///Users/duyvo/Downloads/thucduong-shop/toankhaisang-vnedu-parent-package/vnedu-parent-seed-data.json)** — **Kho Local Data chạy Offline 100%**, gồm sẵn 4 hồ sơ con ở 4 cấp học (trong đó **`Nguyễn Minh Khôi` — `HS12A01`, Lớp `12A` `#ryo9xp`** khớp trực tiếp với dữ liệu của gói Azota LMS), bảng điểm, tin nhắn OTT/SMS, thời khóa biểu, hóa đơn học phí VietQR, phiếu bé ngoan, thực đơn dinh dưỡng và lịch sử đo chiều cao/cân nặng WHO.
3. **[vnedu-parent-engine.ts](file:///Users/duyvo/Downloads/thucduong-shop/toankhaisang-vnedu-parent-package/vnedu-parent-engine.ts)** — Bộ Engine quản lý LocalStorage Database, Đồng bộ tự động với Azota LMS, Chống trùng thông báo, Liên kết hồ sơ con theo Mã HS, Sinh mã VietQR động, In biên lai học phí PDF và Phân loại thể chất chuẩn WHO.
4. **[VnEduParentConnectPortal.tsx](file:///Users/duyvo/Downloads/thucduong-shop/toankhaisang-vnedu-parent-package/VnEduParentConnectPortal.tsx)** — Giao diện React + Tailwind CSS hoàn chỉnh tái tạo toàn bộ 8 màn hình của `vnEdu Connect`, tự động đổi màu giao diện giữa **K-12 (Xanh Dương)** và **Mầm non (Vàng Cam Hươu Cao Cổ)**, kèm **Trợ lý AI Phụ huynh nổi (`Floating Chatbot Robot`)**.
5. **[README_PROMPT_AISTUDIO.md](file:///Users/duyvo/Downloads/thucduong-shop/toankhaisang-vnedu-parent-package/README_PROMPT_AISTUDIO.md)** — Tài liệu hướng dẫn và Master Prompt nằm sẵn trong thư mục gói.

---

## 3. Câu Lệnh Master Prompt Gửi Cho Google AI Studio (Copy-Paste Nguyên Văn)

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
