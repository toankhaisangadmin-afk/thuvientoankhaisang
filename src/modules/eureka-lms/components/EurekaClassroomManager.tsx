import React, { useState } from "react";
import { Download, Plus, Trash2, Upload, UserPlus, Users } from "lucide-react";
import {
  exportEurekaGradebookToCsv,
  parseStudentsFromSpreadsheetPaste,
} from "../eureka-repository";
import type {
  EurekaAssignmentConfig,
  EurekaClassroom,
  EurekaClassroomStudent,
  EurekaStudentSubmission,
} from "../eureka-types";

interface EurekaClassroomManagerProps {
  classrooms: EurekaClassroom[];
  selectedClassroomId: string;
  assignments: EurekaAssignmentConfig[];
  submissions: EurekaStudentSubmission[];
  onSelectClassroom: (id: string) => void;
  onCreateClassroom: (classroom: EurekaClassroom) => void;
  onDeleteClassroom: (id: string) => void;
  onAddStudent: (classroomId: string, student: EurekaClassroomStudent) => void;
  onBulkAddStudents: (classroomId: string, students: EurekaClassroomStudent[]) => void;
  onRemoveStudent: (classroomId: string, studentId: string) => void;
  onNotify: (msg: string) => void;
}

export const EurekaClassroomManager: React.FC<EurekaClassroomManagerProps> = ({
  classrooms,
  selectedClassroomId,
  assignments,
  submissions,
  onSelectClassroom,
  onCreateClassroom,
  onDeleteClassroom,
  onAddStudent,
  onBulkAddStudents,
  onRemoveStudent,
  onNotify,
}) => {
  const [newClassName, setNewClassName] = useState("");
  const [newClassGrade, setNewClassGrade] = useState<10 | 11 | 12>(12);
  const [newClassGroup, setNewClassGroup] = useState("Chính khóa");
  const [newSchoolYear, setNewSchoolYear] = useState("2025 - 2026");

  const [singleStudentName, setSingleStudentName] = useState("");
  const [singleStudentGender, setSingleStudentGender] = useState<"Nam" | "Nữ">("Nam");
  const [singleStudentPhone, setSingleStudentPhone] = useState("");
  const [excelPasteText, setExcelPasteText] = useState("");
  const [showBulkImport, setShowBulkImport] = useState(false);

  const selectedClassroom =
    classrooms.find((c) => c.id === selectedClassroomId) || classrooms[0] || null;

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newClassName.trim();
    if (!cleanName) return;
    const hashId = Math.random().toString(36).substring(2, 8).toUpperCase();
    const created: EurekaClassroom = {
      id: `eur-cls-${Date.now()}`,
      azotaClassroomId: 0,
      hashId,
      name: cleanName,
      schoolYear: newSchoolYear.trim() || "2025 - 2026",
      gradeLevel: newClassGrade,
      groupName: newClassGroup.trim() || "Chính khóa",
      allowFreeChooseName: true,
      showMarkTableToStudent: true,
      allowSelfRegister: false,
      students: [],
      createdAt: new Date().toISOString(),
    };
    onCreateClassroom(created);
    onSelectClassroom(created.id);
    setNewClassName("");
    onNotify(`Đã tạo lớp ${created.name} (Mã lớp: ${created.hashId}).`);
  };

  const handleAddSingle = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClassroom || !singleStudentName.trim()) return;
    const seq = String(selectedClassroom.students.length + 1).padStart(2, "0");
    const prefix = `HS${selectedClassroom.name.replace(/[^A-Z0-9]/gi, "").toUpperCase() || "TKS"}`;
    const newStu: EurekaClassroomStudent = {
      id: `stu-${Date.now()}`,
      studentCode: `${prefix}${seq}`,
      fullName: singleStudentName.trim(),
      gender: singleStudentGender,
      parentPhone: singleStudentPhone.trim(),
      isVerifiedAccount: false,
      completedAssignments: 0,
      averageScore10: 0,
      lastActiveAt: new Date().toISOString(),
    };
    onAddStudent(selectedClassroom.id, newStu);
    setSingleStudentName("");
    setSingleStudentPhone("");
    onNotify(`Đã thêm học sinh ${newStu.fullName} vào lớp ${selectedClassroom.name}.`);
  };

  const handleBulkImport = () => {
    if (!selectedClassroom || !excelPasteText.trim()) return;
    const imported = parseStudentsFromSpreadsheetPaste(
      excelPasteText,
      selectedClassroom.name,
      selectedClassroom.students.length,
    );
    if (imported.length === 0) return;
    onBulkAddStudents(selectedClassroom.id, imported);
    setExcelPasteText("");
    setShowBulkImport(false);
    onNotify(`Đã nhập ${imported.length} học sinh vào lớp ${selectedClassroom.name}.`);
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Create + List Classrooms */}
        <div className="lg:col-span-4 space-y-4">
          <form
            onSubmit={handleCreate}
            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
          >
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Tạo lớp học mới
            </h3>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Tên lớp
              </label>
              <input
                type="text"
                required
                value={newClassName}
                onChange={(e) => setNewClassName(e.target.value)}
                placeholder="Ví dụ: 12A1 - Ôn thi THPT"
                className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Khối lớp
                </label>
                <select
                  value={newClassGrade}
                  onChange={(e) => setNewClassGrade(Number(e.target.value) as 10 | 11 | 12)}
                  className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                >
                  <option value={10}>Khối 10</option>
                  <option value={11}>Khối 11</option>
                  <option value={12}>Khối 12</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Năm học
                </label>
                <input
                  type="text"
                  value={newSchoolYear}
                  onChange={(e) => setNewSchoolYear(e.target.value)}
                  className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Nhóm / Chuyên đề
              </label>
              <input
                type="text"
                value={newClassGroup}
                onChange={(e) => setNewClassGroup(e.target.value)}
                className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <button
              type="submit"
              className="w-full min-h-[42px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>Tạo lớp học</span>
            </button>
          </form>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                Danh sách lớp ({classrooms.length})
              </span>
            </div>
            {classrooms.length === 0 ? (
              <p className="px-1 py-4 text-xs text-slate-500 dark:text-slate-400">
                Chưa có lớp học nào. Tạo lớp đầu tiên ở biểu mẫu phía trên.
              </p>
            ) : (
              <div className="space-y-1.5">
                {classrooms.map((cls) => {
                  const active = selectedClassroom?.id === cls.id;
                  return (
                    <div
                      key={cls.id}
                      className={`rounded-xl border p-3 transition-colors flex items-center justify-between gap-2 ${
                        active
                          ? "border-blue-600 bg-blue-50/60 dark:bg-blue-950/30"
                          : "border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectClassroom(cls.id)}
                        className="flex-1 text-left min-w-0 cursor-pointer"
                      >
                        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {cls.name}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                          <span>Khối {cls.gradeLevel}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{cls.students.length} HS</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">{cls.hashId}</span>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteClassroom(cls.id)}
                        aria-label={`Xóa lớp ${cls.name}`}
                        className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right: Student Roster */}
        <div className="lg:col-span-8">
          {!selectedClassroom ? (
            <div className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-10 text-center space-y-3">
              <Users className="h-10 w-10 mx-auto text-slate-400" />
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Chưa chọn lớp học
              </h3>
              <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Hãy tạo một lớp học mới ở cột bên trái để bắt đầu thêm danh sách học sinh, nhập từ Excel/CSV và giao bài tập trực tuyến.
              </p>
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
                <div>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                    Lớp {selectedClassroom.name}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Khối {selectedClassroom.gradeLevel} · {selectedClassroom.schoolYear} ·{" "}
                    {selectedClassroom.groupName} · Mã tham gia:{" "}
                    <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                      {selectedClassroom.hashId}
                    </span>
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowBulkImport((v) => !v)}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>Nhập nhanh Excel / CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const classSubs = submissions.filter(
                        (s) => s.classroomId === selectedClassroom.id,
                      );
                      exportEurekaGradebookToCsv({
                        classroom: selectedClassroom,
                        assignment: assignments[0],
                        submissions: classSubs,
                      });
                    }}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Xuất CSV</span>
                  </button>
                </div>
              </div>

              {showBulkImport && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-4 space-y-3">
                  <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Dán danh sách từ Excel/Google Sheets (mỗi dòng 1 học sinh: Họ tên [Tab/Phẩy] Giới tính [Tab/Phẩy] Ngày sinh [Tab/Phẩy] SĐT)
                  </div>
                  <textarea
                    rows={4}
                    value={excelPasteText}
                    onChange={(e) => setExcelPasteText(e.target.value)}
                    placeholder={"Nguyễn Văn An\tNam\t15/03/2008\t0901234567\nTrần Thị Bình\tNữ\t22/08/2008\t0907654321"}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
                  />
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowBulkImport(false)}
                      className="min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer"
                    >
                      Đóng
                    </button>
                    <button
                      type="button"
                      onClick={handleBulkImport}
                      className="min-h-[36px] px-4 py-1.5 rounded-xl bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                    >
                      Nhập vào danh sách lớp
                    </button>
                  </div>
                </div>
              )}

              {/* Quick single student add */}
              <form onSubmit={handleAddSingle} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                <input
                  type="text"
                  required
                  value={singleStudentName}
                  onChange={(e) => setSingleStudentName(e.target.value)}
                  placeholder="Họ và tên học sinh..."
                  className="sm:col-span-5 min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                />
                <select
                  value={singleStudentGender}
                  onChange={(e) => setSingleStudentGender(e.target.value as "Nam" | "Nữ")}
                  className="sm:col-span-2 min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                >
                  <option value="Nam">Nam</option>
                  <option value="Nữ">Nữ</option>
                </select>
                <input
                  type="text"
                  value={singleStudentPhone}
                  onChange={(e) => setSingleStudentPhone(e.target.value)}
                  placeholder="SĐT phụ huynh (tuỳ chọn)"
                  className="sm:col-span-3 min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                />
                <button
                  type="submit"
                  className="sm:col-span-2 min-h-[40px] rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  <span>Thêm HS</span>
                </button>
              </form>

              {/* Roster Table */}
              {selectedClassroom.students.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  Lớp {selectedClassroom.name} chưa có học sinh. Nhập từng học sinh ở biểu mẫu trên hoặc dán danh sách Excel/CSV.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                        <th className="py-2.5 px-2">STT</th>
                        <th className="py-2.5 px-2">Mã HS</th>
                        <th className="py-2.5 px-2">Họ và tên</th>
                        <th className="py-2.5 px-2">Giới tính</th>
                        <th className="py-2.5 px-2">SĐT Phụ huynh</th>
                        <th className="py-2.5 px-2 text-right">Đã nộp</th>
                        <th className="py-2.5 px-2 text-right">ĐTB</th>
                        <th className="py-2.5 px-2 text-right">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {selectedClassroom.students.map((st, idx) => (
                        <tr
                          key={st.id}
                          className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                        >
                          <td className="py-2.5 px-2 font-mono tabular-nums text-xs text-slate-500">
                            {idx + 1}
                          </td>
                          <td className="py-2.5 px-2 font-mono text-xs font-semibold text-blue-700 dark:text-blue-400">
                            {st.studentCode}
                          </td>
                          <td className="py-2.5 px-2 font-medium text-slate-900 dark:text-slate-100">
                            {st.fullName}
                          </td>
                          <td className="py-2.5 px-2 text-xs text-slate-600 dark:text-slate-400">
                            {st.gender}
                          </td>
                          <td className="py-2.5 px-2 font-mono text-xs text-slate-600 dark:text-slate-400">
                            {st.parentPhone || "—"}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums text-xs">
                            {st.completedAssignments}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                            {st.completedAssignments > 0 ? st.averageScore10.toFixed(2) : "—"}
                          </td>
                          <td className="py-2.5 px-2 text-right">
                            <button
                              type="button"
                              onClick={() => onRemoveStudent(selectedClassroom.id, st.id)}
                              aria-label={`Xóa học sinh ${st.fullName}`}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
