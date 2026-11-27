# Hướng Dẫn Chi Tiết Cho Google AI Studio: Lấy Toàn Bộ Dữ Liệu, Cấu Trúc Giao Diện & Logic LMS Của `azota.vn` Tích Hợp Vào `toankhaisang.app` (Kèm Local Data Engine)

- **Phiên bản quy chuẩn:** `v1.0 — REA Deep-Engineered Azota LMS Standard`
- **Thư mục đóng gói:** [`/Users/duyvo/Downloads/thucduong-shop/toankhaisang-azota-lms-package/`](file:///Users/duyvo/Downloads/thucduong-shop/toankhaisang-azota-lms-package/README_PROMPT_AISTUDIO.md)
- **File nén `.zip` sẵn sàng tải lên AI Studio:** **[toankhaisang-azota-lms-package.zip](file:///Users/duyvo/Downloads/thucduong-shop/toankhaisang-azota-lms-package.zip)**

---

## 1. Báo Cáo Kết Quả Phân Tích Kỹ Thuật Ngược (`rea-main`) Trên Toàn Trang `azota.vn`

Bằng cách kết hợp phiên đăng nhập thực tế trên trình duyệt (`https://azota.vn/vi/admin/dashboard-welcome` — Tài khoản: **`Toán Khai Sáng Admin`**, ID: `168967647`) và bộ công cụ phân tích tĩnh **`rea-main`**, chúng tôi đã tải và giải mã toàn bộ **196 gói Angular/Webpack JavaScript bundles** từ CDN `https://nextcdnnew.azota.vn/cdnazota/azt-build/teacher-mod-build/angular-teacher-mod/...`:

1. **Bản đồ 1.559 REST API Endpoints & 88 Angular Router Paths:**
   - **Cơ chế xác thực 2 tầng của Azota:**
     - Tầng 1: Dùng `Authorization: Bearer <HS256_JWT>` gọi `GET https://azt-teacher-api.azota.vn/api/Auth/ExchangeAccessToken`.
     - Tầng 2: Nhận về `ExchangeToken` (chuẩn chữ ký `ES512`) và đính kèm header `Authorization: ExchangeToken <ES512_JWT>` cho mọi truy vấn dữ liệu.
   - **Các API cốt lõi đã trích xuất & đồng bộ về Local Data:**
     - `GET /api/common-list/azota-subject-and-levels` → Cây phân cấp 12 Khối lớp × Môn học (Môn Toán: `schoolSubjectId = 40`).
     - `GET /api/common-list/exam-purposes` → 13 Mục đích kỳ thi (Ôn tập chương, Giữa kỳ I/II, Cuối kỳ I/II, Thi tốt nghiệp THPT Quốc Gia, Thi vào lớp 10).
     - `GET /api/Question/GetTags` → 4 Cấp độ nhận thức chuẩn (`1: NB - Nhận biết`, `2: TH - Thông hiểu`, `3: VD - Vận dụng`, `4: VDC - Vận dụng cao`).
     - `GET /api/ListClassroom/GetClassroomGroupData` & `POST /api/Classroom/CreateClassroomWithGroup` → Quản lý lớp học theo niên khóa (đã lấy về **Lớp `12A`**, `id: 2694109`, `hashId: "ryo9xp"`, năm học `2026 - 2027`).
     - `POST /api/StudentManagementForTeacher/SaveObj` & `SaveStudentWithExcel` → Thêm học sinh đơn lẻ hoặc nhập hàng loạt từ Excel.
     - `POST /api/DocumentMarketSearch/ListDocuments` → Tìm kiếm & duyệt **366+ bộ đề Toán THPT** trên Chợ tài liệu Azota (`169` đề Khối 12 + `87` đề Khối 11 + `110` đề Khối 10).
     - `GET /api/DocumentMarketManageDocument/GetDocumentDetailByHash` & `GET /api/DocumentMarketQuestion/ListDocumentQuestions` → Lấy toàn bộ danh sách câu hỏi, hình vẽ, đáp án và lời giải chi tiết của từng bộ đề.
     - `POST /api/DocumentConfig/SaveExamConfig` (từ chunk `7546.47186d13d87a52ae.js`) → 22 thông số cấu hình giao đề thi/bài tập cho học sinh (bao gồm `examTrueFalseQuestionMarkConfigObj` cho thang điểm Đúng/Sai lũy tiến `0.1 -> 0.25 -> 0.5 -> 1.0`, `whoAllow`, `classroomIds`, `mixQuestion`, `autoMonitor`, `allowPracticeMistake`).

2. **Giải mã Định dạng Câu hỏi (`AnswerTypeService` trong `main.js`) & Công thức Toán MathML:**
   - Trong `main.js` (byte offset `890750`), Azota định nghĩa 10 mã `answerType`:
     - `answerType = 1` (`oneChoiceAnswer`) → **Phần I: Trắc nghiệm 4 phương án A, B, C, D**.
     - `answerType = 5` (`trueFalseAnswer`) → **Phần II: Trắc nghiệm Đúng/Sai 4 mệnh đề a, b, c, d** (mảng `answerResult` lưu các key `"A"`, `"B"`, `"C"`, `"D"` có giá trị **Đúng**).
     - `answerType = 4` (`fillAnswer`) và `answerType = 3` (`essayAnswer`) → **Phần III: Trắc nghiệm trả lời ngắn điền đáp số** (ví dụ `answerResult: ["8,49"]`).
   - Bộ công cụ [`harvest-azota-data.mjs`](file:///Users/duyvo/Downloads/thucduong-shop/toankhaisang-azota-lms-package/harvest-azota-data.mjs) đã chuyển đổi tự động 100% thẻ `<span class="tex2jax_process azt-mathml"><math ...>...</math></span>` sang **LaTeX chuẩn `$...$`** và bóc tách thẻ ảnh độc quyền `@[]{"link":"https://..."}@[]` sang mảng `imageUrls`.

---

## 2. Danh Sách 6 File Trong Gói `toankhaisang-azota-lms-package` Cần Upload Lên AI Studio

Bạn mở thư mục [`/Users/duyvo/Downloads/thucduong-shop/toankhaisang-azota-lms-package/`](file:///Users/duyvo/Downloads/thucduong-shop/toankhaisang-azota-lms-package/) (hoặc giải nén **[toankhaisang-azota-lms-package.zip](file:///Users/duyvo/Downloads/thucduong-shop/toankhaisang-azota-lms-package.zip)**) và tải lên dự án `toankhaisang.app` trên Google AI Studio:

1. **[azota-types.ts](file:///Users/duyvo/Downloads/thucduong-shop/toankhaisang-azota-lms-package/azota-types.ts)** — Hệ thống TypeScript Interfaces cho Đề thi 3 phần, Lớp học, Học sinh, Cấu hình giao bài, Bài nộp và Local Database.
2. **[azota-seed-data.json](file:///Users/duyvo/Downloads/thucduong-shop/toankhaisang-azota-lms-package/azota-seed-data.json)** — **Kho Local Data (`714 KB`)** gồm **16 bộ đề thi Toán THPT thực tế Khối 10, 11, 12 (338 câu hỏi chuẩn LaTeX + lời giải)**, Lớp `12A` (`#ryo9xp`), Lớp `11A1`, danh sách học sinh, bài giao và bảng điểm mẫu.
3. **[azota-market-catalog.json](file:///Users/duyvo/Downloads/thucduong-shop/toankhaisang-azota-lms-package/azota-market-catalog.json)** — Danh mục **90+ đề thi & tài liệu Toán THPT** từ Chợ tài liệu Azota.
4. **[azota-importer.ts](file:///Users/duyvo/Downloads/thucduong-shop/toankhaisang-azota-lms-package/azota-importer.ts)** — Bộ quản lý LocalStorage Database, Chấm điểm 3 phần chuẩn Azota, Parser tạo đề riêng từ Word/LaTeX, Rút phiếu bài tập Toán theo ma trận, Nhập học sinh từ Excel, Xuất bảng điểm Excel CSV và Xuất đề ra Word `.doc`.
5. **[AzotaTeacherClassroomLMS.tsx](file:///Users/duyvo/Downloads/thucduong-shop/toankhaisang-azota-lms-package/AzotaTeacherClassroomLMS.tsx)** — Giao diện React + Tailwind CSS hoàn chỉnh tích hợp cả 8 phân hệ Giáo viên & Học sinh.
6. **[harvest-azota-data.mjs](file:///Users/duyvo/Downloads/thucduong-shop/toankhaisang-azota-lms-package/harvest-azota-data.mjs)** & **[README_PROMPT_AISTUDIO.md](file:///Users/duyvo/Downloads/thucduong-shop/toankhaisang-azota-lms-package/README_PROMPT_AISTUDIO.md)** — Script kéo dữ liệu từ Azota API về Local Data và hướng dẫn tích hợp.

---

## 3. Hướng Dẫn Chi Tiết Cách Lấy Thêm Dữ Liệu Từ Azota Về Local Data Của Ứng Dụng

### 3.1. Cơ chế Local Data Tự Động (`azota-seed-data.json` ⇄ `LocalStorage`)
- Ngay khi người dùng mở ứng dụng, hàm `loadAzotaLocalDatabase()` trong [`azota-importer.ts`](file:///Users/duyvo/Downloads/thucduong-shop/toankhaisang-azota-lms-package/azota-importer.ts) kiểm tra khóa `toankhaisang_azota_lms_local_db_v1` trong `window.localStorage`:
  - Nếu chưa có, hệ thống nạp ngay toàn bộ **16 bộ đề (338 câu hỏi)**, **2 lớp học (`12A`, `11A1`)**, **2 bài giao** và **4 bài nộp** từ [`azota-seed-data.json`](file:///Users/duyvo/Downloads/thucduong-shop/toankhaisang-azota-lms-package/azota-seed-data.json).
  - Mọi thao tác thêm lớp, nhập học sinh từ Excel, tạo đề riêng của giáo viên, rút phiếu bài tập Toán, cấu hình giao bài cho lớp hay học sinh nộp bài đều tự động cập nhật xuống `LocalStorage`.
  - Khi muốn đóng gói dữ liệu Local mới nhất thành file cứng trong dự án, giáo viên chỉ cần bấm nút **`⬇ Tải JSON`** ở góc dưới bên trái Sidebar để tải file `.json` về và chép đè vào `azota-seed-data.json`.

### 3.2. Cách chạy Script `harvest-azota-data.mjs` để kéo thêm đề mới từ `azota.vn` về Local Data
Bất cứ khi nào bạn muốn kéo thêm đề mới từ Chợ tài liệu Azota hoặc từ một tài khoản Giáo viên Azota khác về file [`azota-seed-data.json`](file:///Users/duyvo/Downloads/thucduong-shop/toankhaisang-azota-lms-package/azota-seed-data.json):
1. Đăng nhập `https://azota.vn/vi/admin/dashboard-welcome` trên trình duyệt.
2. Mở **DevTools (`F12`) → Tab Network**, lọc `azt-teacher-api`, bấm vào một request bất kỳ và copy chuỗi token trong header `Authorization` (`ExchangeToken eyJhbGci...` hoặc `Bearer eyJhbGci...`).
3. Mở Terminal tại thư mục `toankhaisang-azota-lms-package/` và chạy:
   ```bash
   node harvest-azota-data.mjs --token="eyJhbGciOiJFUzUxMi..." --grades=10,11,12 --subject=40
   ```
4. Script sẽ tự động tải danh sách đề, câu hỏi, lời giải, chuyển đổi toàn bộ MathML sang LaTeX `$...$` và ghi trực tiếp vào `azota-seed-data.json` & `azota-market-catalog.json`.

---

## 4. Câu Lệnh Master Prompt Gửi Cho Google AI Studio (Copy-Paste Nguyên Văn)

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
