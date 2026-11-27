# Gói Tích Hợp Toàn Diện Azota Teacher & Classroom LMS Vào `toankhaisang.app` (`v1.0 — REA Deep-Engineered`)

Bộ đóng gói này chứa toàn bộ **Mã nguồn Giao diện & Logic LMS của Giáo viên/Học sinh**, **Bộ Thu thập Dữ liệu (`harvest-azota-data.mjs`)**, và **Kho Dữ liệu Local (`azota-seed-data.json` & `azota-market-catalog.json`)** được trích xuất trực tiếp từ `https://azota.vn/vi/admin/dashboard-welcome` và `https://azt-teacher-api.azota.vn/api/...` bằng bộ công cụ phân tích tĩnh **`rea-main` (`rea@6.10.1`)**.

---

## 1. Cấu Trúc Các File Trong Thư Mục `toankhaisang-azota-lms-package/`

| Tên file | Vai trò & Nội dung kỹ thuật |
|---|---|
| **`azota-types.ts`** | Toàn bộ TypeScript Interfaces chuẩn hóa từ 196 gói Angular/Webpack JS bundles của Azota: `AzotaExamDocument`, `AzotaNormalizedQuestion` (10 mã `answerType`: `1` = MCQ 4 phương án, `5` = Đúng/Sai 4 ý, `4`/`3` = Trả lời ngắn), `AzotaClassroom` (Lớp `12A` `#ryo9xp`), `AzotaClassroomStudent`, `AzotaAssignmentConfig` (22 thông số giao đề từ `SaveExamConfig`), `AzotaStudentSubmission`, `AzotaLocalDatabasePayload`. |
| **`azota-seed-data.json`** | **Local Data sẵn sàng chạy Offline 100%**: Chứa **16 bộ đề thi Toán THPT thực tế Khối 10, 11, 12 (338 câu hỏi)** đã giải mã toàn bộ thẻ `<math xmlns="http://www.w3.org/1998/Math/MathML">` sang **LaTeX chuẩn `$...$`**, bóc tách ảnh `@[]{"link":"..."}@[]`, kèm Lớp học **`12A` (`id: 2694109`, `hashId: "ryo9xp"`)**, Lớp **`11A1`**, 2 bài giao mẫu và 4 bài nộp mẫu đã chấm điểm 3 phần. |
| **`azota-market-catalog.json`** | Danh mục **90+ tài liệu & đề thi Môn Toán Khối 10–11–12** (trên tổng số **366+ đề Toán** của Chợ tài liệu Azota) kèm `id`, `hashId`, `tenantFullName`, `schoolLevelId`, `purposeId`. |
| **`harvest-azota-data.mjs`** | Script Node.js kéo dữ liệu trực tiếp từ `https://azt-teacher-api.azota.vn/api/...` về Local Data (`azota-seed-data.json`), tự động đổi `Bearer JWT` sang `ExchangeToken (ES512)` và chuyển đổi MathML sang LaTeX `$...$`. |
| **`azota-importer.ts`** | Bộ Engine xử lý Local Data (`loadAzotaLocalDatabase`, `saveAzotaLocalDatabase`), Bộ chấm điểm 3 phần chuẩn Azota (`gradeAzotaStudentSubmission` với thang điểm lũy tiến Đúng/Sai `0.1 -> 0.25 -> 0.5 -> 1.0`), Bộ Parser tạo đề riêng của giáo viên từ Word/LaTeX (`parseTeacherRawTextToAzotaExam`), Bộ rút Phiếu Bài Tập Toán theo ma trận (`buildAzotaMathWorksheetFromMatrix`), Nhập học sinh hàng loạt từ Excel (`parseStudentsFromExcelPaste`), Xuất bảng điểm Excel CSV (`exportClassroomGradebookToCsv`) và Xuất đề ra Word `.doc` (`downloadAzotaExamAsWordDoc`). |
| **`AzotaTeacherClassroomLMS.tsx`** | Giao diện React + Tailwind CSS hoàn chỉnh tái tạo toàn bộ 8 phân hệ của Azota Teacher & Student LMS, có nút thu gọn Sidebar trái (`Ctrl+B`). |

---

## 2. Hướng Dẫn Kéo Thêm Dữ Liệu Mới Từ Azota Về Local Data Của Ứng Dụng

### Cách 1: Chạy trực tiếp trong trình duyệt (LocalStorage Persistence)
Khi ứng dụng khởi chạy, hàm `loadAzotaLocalDatabase()` trong `azota-importer.ts` tự động nạp toàn bộ dữ liệu từ `azota-seed-data.json` vào khóa LocalStorage `toankhaisang_azota_lms_local_db_v1`.
- Mọi thao tác của giáo viên (Tạo lớp mới, Nhập danh sách học sinh từ Excel, Tạo đề riêng, Rút phiếu bài tập Toán, Giao bài qua Link/QR) và mọi bài nộp của học sinh đều được lưu tức thì vào Local Data của trình duyệt.
- Giáo viên có thể bấm nút **`⬇ Tải JSON`** ở góc dưới bên trái Sidebar để xuất toàn bộ Local Data ra file `.json` và thay thế trực tiếp vào `azota-seed-data.json` trong mã nguồn.

### Cách 2: Kéo thêm đề thi & lớp học trực tiếp từ API `azt-teacher-api.azota.vn` bằng `harvest-azota-data.mjs`
1. Mở trang `https://azota.vn/vi/admin/dashboard-welcome` trên Chrome và đăng nhập tài khoản giáo viên.
2. Mở **DevTools (F12) → Tab Network**, bấm vào một mục bất kỳ (ví dụ *Đề thi* hoặc *Chợ tài liệu*), copy giá trị header `Authorization: ExchangeToken eyJhbGciOiJFUzUxMi...` (hoặc `Bearer eyJhbGci...`).
3. Chạy lệnh trong Terminal để kéo toàn bộ đề mới về file Local `azota-seed-data.json`:
   ```bash
   node harvest-azota-data.mjs --token="eyJhbGciOiJFUzUxMi..." --grades=10,11,12 --subject=40
   ```

---

## 3. Master Prompt Dành Cho Google AI Studio (Copy-Paste Nguyên Văn)

```text
Tôi vừa tải lên bộ file từ gói `toankhaisang-azota-lms-package` (gồm `azota-types.ts`, `azota-seed-data.json`, `azota-market-catalog.json`, `harvest-azota-data.mjs`, `azota-importer.ts`, và `AzotaTeacherClassroomLMS.tsx`) — được phân tích kỹ thuật ngược (REA) từ `https://azota.vn/vi/admin/dashboard-welcome` và hệ thống API `https://azt-teacher-api.azota.vn/api/...`.

Hãy tích hợp trọn vẹn phân hệ này vào dự án web `toankhaisang.app` hiện tại của tôi theo nguyên tắc ZERO-CONFLICT (không làm ảnh hưởng tới Firebase Auth và các module hiện có):

1. KẾT NỐI VÀO MENU CHÍNH & ĐỒNG BỘ TÀI KHOẢN GIÁO VIÊN / HỌC SINH:
   - Đặt bộ file vào thư mục module (ví dụ `src/modules/azota-lms/` hoặc `components/azota-lms/`).
   - Thêm mục điều hướng nổi bật trên thanh Header / Sidebar của `toankhaisang.app`: "🏫 Quản Lý Lớp & Giao Bài Azota LMS" để mở `<AzotaTeacherClassroomLMS currentUser={currentUser} />`.
   - Khi giáo viên tạo đề riêng hoặc rút Phiếu bài tập Toán trong `<AzotaTeacherClassroomLMS />`, sử dụng callback `onSyncExamToGlobalArena` để đồng bộ luôn bộ đề đó sang Thư viện Đề Thi Chuẩn của `toankhaisang.app`.

2. NẠP & LƯU TRỮ BỀN VỮNG LOCAL DATA (`azota-seed-data.json` + `LocalStorage` / `Firestore`):
   - Khởi tạo dữ liệu Local ngay lập tức từ `azota-seed-data.json` thông qua `loadAzotaLocalDatabase()` trong `azota-importer.ts` (gồm sẵn 16 bộ đề thi Toán thực tế Khối 10-11-12 với 338 câu hỏi đã chuyển đổi MathML sang LaTeX `$...$`, Lớp học `12A` `#ryo9xp`, Lớp `11A1`, danh sách học sinh, bài giao và bảng điểm).
   - Kết nối bộ hiển thị Toán học (KaTeX / MathJax) của ứng dụng để render sắc nét mọi công thức LaTeX `$...$` và `$$...$$` trong câu hỏi, phương án trả lời, mệnh đề Đúng/Sai và lời giải chi tiết.

3. VẬN HÀNH ĐẦY ĐỦ 8 PHÂN HỆ CHUẨN AZOTA TRONG ỨNG DỤNG:
   - (1) Màn hình chính `dashboard-welcome`: 4 ô thao tác nhanh (Tạo bài tập/đề thi, Tạo phiếu bài tập Toán, Tải đề từ kho đề Azota, Giao bài qua Link/QR) cùng danh sách Lớp học và Bài đã giao.
   - (2) Quản lý Lớp học & Học sinh (`classroom_manager`): Tạo lớp theo Khối 10/11/12 & Năm học, thêm từng học sinh hoặc dán danh sách hàng loạt từ Excel (`parseStudentsFromExcelPaste`), cấp mã học sinh tự động (`HS12A01...`) và theo dõi điểm trung bình.
   - (3) Kho Đề Thi Chuẩn Azota (`exam_library`): Lọc đề theo Khối 10/11/12, Mục đích kỳ thi (`exam-purposes`), Nguồn đề, xem trước toàn bộ câu hỏi + đáp án + lời giải, tải đề ra file Word `.doc` (`downloadAzotaExamAsWordDoc`) hoặc bấm 1 chạm "Giao đề này cho Lớp".
   - (4) Tạo Đề Riêng Giáo Viên & Phiếu Bài Tập Toán (`teacher_private_exams`):
     + Chế độ 1: Soạn/dán đề từ Word & LaTeX (`parseTeacherRawTextToAzotaExam`) tự động bóc tách Phần I (4 lựa chọn `*A, B, C, D`), Phần II (Đúng/Sai 4 mệnh đề `*a, b, c, d`), Phần III (`Đáp số: ...`) và `Lời giải: ...`.
     + Chế độ 2: Rút Phiếu Bài Tập Toán theo Ma trận 3 Phần (`buildAzotaMathWorksheetFromMatrix`) theo Khối lớp, Từ khóa chuyên đề và 4 cấp độ nhận thức (`NB`, `TH`, `VD`, `VDC`).
   - (5) Cấu hình Giao Bài Tập / Đề Thi Cho Học Sinh (`assignment_config`): Thiết lập hình thức giao (Đề thi bấm giờ vs Bài tập không giới hạn giờ), chọn lớp nhận bài, đối tượng được phép thi (`whoAllow`), thang điểm Đúng/Sai lũy tiến (`0.1 - 0.25 - 0.5 - 1.0`), đảo câu hỏi, giám sát chuyển Tab chống gian lận, và phát hành Mã Link/QR rút gọn.
   - (6) Phòng Làm Bài Của Học Sinh (`student_exam_portal`): Học sinh chọn tên từ danh sách lớp hoặc nhập tên tự do, làm bài đủ 3 phần với đồng hồ đếm ngược, cảnh báo số lần rời Tab, chấm điểm tự động ngay khi nộp bài và có nút "🔁 Làm lại các câu sai" (`PracticeMistakeStart`).
   - (7) Bảng Điểm Lớp Học & Xuất Excel (`gradebook_omr`): Tổng hợp điểm Phần I / Phần II / Phần III, thời gian làm bài, số lần chuyển Tab và xuất file Excel (`.CSV` UTF-8) bằng `exportClassroomGradebookToCsv`.
   - (8) Trung tâm Đồng bộ Local Data (`local_data_harvester`): Cho phép tải xuống bản sao lưu JSON toàn bộ dữ liệu Local hoặc khôi phục về trạng thái Seed chuẩn.
```
