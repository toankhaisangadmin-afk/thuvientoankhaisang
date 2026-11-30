/**
 * @tks/infrastructure-workspace — Google Classroom Service + Sync Map Persistence
 */

import type {
  GoogleClassroomCourse,
  GoogleClassroomCourseWorkItem,
  GoogleClassroomStudent,
  GoogleClassroomSubmissionItem,
  GoogleClassroomSyncMap,
} from "../../domain/ports";
import { requireWorkspaceToken } from "./shared";

export type {
  GoogleClassroomCourse,
  GoogleClassroomCourseWorkItem,
  GoogleClassroomStudent,
  GoogleClassroomSubmissionItem,
  GoogleClassroomSyncMap,
};

export async function listGoogleClassroomCourses(
  accessToken?: string | null,
): Promise<GoogleClassroomCourse[]> {
  const token = requireWorkspaceToken(accessToken);
  const res = await fetch("https://classroom.googleapis.com/v1/courses?pageSize=30", {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = (await res.json()) as {
    courses?: GoogleClassroomCourse[];
    error?: { message?: string };
  };
  if (!res.ok) {
    throw new Error(
      data.error?.message || "Không thể tải danh sách lớp từ Google Classroom.",
    );
  }
  return Array.isArray(data.courses) ? data.courses : [];
}

export async function listGoogleClassroomStudents(
  courseId: string,
  accessToken?: string | null,
): Promise<GoogleClassroomStudent[]> {
  const token = requireWorkspaceToken(accessToken);
  const safeCourseId = encodeURIComponent(courseId.trim());
  const res = await fetch(
    `https://classroom.googleapis.com/v1/courses/${safeCourseId}/students?pageSize=100`,
    {
      headers: { Authorization: `Bearer ${token}` },
    },
  );
  const data = (await res.json()) as {
    students?: Array<{
      courseId?: string;
      userId?: string;
      profile?: {
        id?: string;
        name?: { fullName?: string };
        emailAddress?: string;
        photoUrl?: string;
      };
    }>;
    error?: { message?: string };
  };
  if (!res.ok) {
    throw new Error(
      data.error?.message || "Không thể tải danh sách học sinh từ Google Classroom.",
    );
  }
  return (data.students || [])
    .filter((s) => Boolean(s.userId))
    .map((s) => ({
      courseId: s.courseId || courseId,
      userId: s.userId || s.profile?.id || "",
      fullName: s.profile?.name?.fullName || s.profile?.emailAddress || `Học sinh ${s.userId}`,
      emailAddress: s.profile?.emailAddress,
      photoUrl: s.profile?.photoUrl,
    }));
}

export async function listGoogleClassroomGuardians(
  courseId: string,
  accessToken?: string | null,
): Promise<Record<string, string>> {
  const token = requireWorkspaceToken(accessToken);
  const safeCourseId = encodeURIComponent(courseId.trim());
  const map: Record<string, string> = {};
  try {
    const res = await fetch(
      `https://classroom.googleapis.com/v1/courses/${safeCourseId}/students/-/guardians?pageSize=100`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    if (res.ok) {
      const data = (await res.json()) as {
        guardians?: Array<{
          studentId?: string;
          invitedEmailAddress?: string;
          guardianProfile?: { emailAddress?: string };
        }>;
      };
      for (const g of data.guardians || []) {
        const email = g.guardianProfile?.emailAddress || g.invitedEmailAddress;
        if (g.studentId && email) {
          map[g.studentId] = email;
        }
      }
    }
  } catch {
    // Guardian links require Google Workspace for Education admin enablement; fail gracefully
  }
  return map;
}

export async function createGoogleClassroomCourseWork(
  params: {
    courseId: string;
    title: string;
    description: string;
    linkUrl?: string;
    maxPoints?: number;
    assigneeMode?: "ALL_STUDENTS" | "INDIVIDUAL_STUDENTS";
    studentIds?: string[];
  },
  accessToken?: string | null,
): Promise<{ courseWorkId: string; alternateLink: string }> {
  const token = requireWorkspaceToken(accessToken);
  const safeCourseId = encodeURIComponent(params.courseId.trim());
  const payload: Record<string, unknown> = {
    title: params.title,
    description: params.description,
    workType: "ASSIGNMENT",
    state: "PUBLISHED",
    maxPoints: params.maxPoints ?? 10,
  };
  if (params.linkUrl && params.linkUrl.startsWith("https://")) {
    payload.materials = [{ link: { url: params.linkUrl, title: params.title } }];
  }
  if (
    params.assigneeMode === "INDIVIDUAL_STUDENTS" &&
    Array.isArray(params.studentIds) &&
    params.studentIds.length > 0
  ) {
    payload.assigneeMode = "INDIVIDUAL_STUDENTS";
    payload.individualStudentsOptions = {
      studentIds: params.studentIds,
    };
  } else {
    payload.assigneeMode = "ALL_STUDENTS";
  }

  const res = await fetch(
    `https://classroom.googleapis.com/v1/courses/${safeCourseId}/courseWork`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    },
  );
  const data = (await res.json()) as {
    id?: string;
    alternateLink?: string;
    error?: { message?: string };
  };
  if (!res.ok || !data.id) {
    throw new Error(
      data.error?.message || "Không thể giao bài tập lên Google Classroom.",
    );
  }
  return {
    courseWorkId: data.id,
    alternateLink: data.alternateLink || "https://classroom.google.com",
  };
}

export async function createGoogleClassroomMaterial(
  params: {
    courseId: string;
    title: string;
    description?: string;
    linkUrl?: string;
    assigneeMode?: "ALL_STUDENTS" | "INDIVIDUAL_STUDENTS";
    studentIds?: string[];
  },
  accessToken?: string | null,
): Promise<{ materialId: string; alternateLink: string }> {
  const token = requireWorkspaceToken(accessToken);
  const safeCourseId = encodeURIComponent(params.courseId.trim());
  const payload: Record<string, unknown> = {
    title: params.title,
    description: params.description || "",
    state: "PUBLISHED",
  };
  if (params.linkUrl && params.linkUrl.startsWith("https://")) {
    payload.materials = [{ link: { url: params.linkUrl, title: params.title } }];
  }
  if (
    params.assigneeMode === "INDIVIDUAL_STUDENTS" &&
    Array.isArray(params.studentIds) &&
    params.studentIds.length > 0
  ) {
    payload.assigneeMode = "INDIVIDUAL_STUDENTS";
    payload.individualStudentsOptions = { studentIds: params.studentIds };
  } else {
    payload.assigneeMode = "ALL_STUDENTS";
  }

  const res = await fetch(
    `https://classroom.googleapis.com/v1/courses/${safeCourseId}/courseWorkMaterials`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    },
  );
  const data = (await res.json()) as {
    id?: string;
    alternateLink?: string;
    error?: { message?: string };
  };
  if (!res.ok || !data.id) {
    throw new Error(
      data.error?.message || "Không thể chia sẻ học liệu lên Google Classroom.",
    );
  }
  return {
    materialId: data.id,
    alternateLink: data.alternateLink || "https://classroom.google.com",
  };
}

export async function postGoogleClassroomAnnouncement(
  params: {
    courseId: string;
    text: string;
    linkUrl?: string;
    linkTitle?: string;
    assigneeMode?: "ALL_STUDENTS" | "INDIVIDUAL_STUDENTS";
    studentIds?: string[];
  },
  accessToken?: string | null,
): Promise<{ announcementId: string; alternateLink: string }> {
  const token = requireWorkspaceToken(accessToken);
  const safeCourseId = encodeURIComponent(params.courseId.trim());
  const payload: Record<string, unknown> = {
    text: params.text,
    state: "PUBLISHED",
  };
  if (params.linkUrl && params.linkUrl.startsWith("https://")) {
    payload.materials = [
      { link: { url: params.linkUrl, title: params.linkTitle || "Tham gia lớp học" } },
    ];
  }
  if (
    params.assigneeMode === "INDIVIDUAL_STUDENTS" &&
    Array.isArray(params.studentIds) &&
    params.studentIds.length > 0
  ) {
    payload.assigneeMode = "INDIVIDUAL_STUDENTS";
    payload.individualStudentsOptions = { studentIds: params.studentIds };
  }

  const res = await fetch(
    `https://classroom.googleapis.com/v1/courses/${safeCourseId}/announcements`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    },
  );
  const data = (await res.json()) as {
    id?: string;
    alternateLink?: string;
    error?: { message?: string };
  };
  if (!res.ok || !data.id) {
    throw new Error(
      data.error?.message || "Không thể đăng thông báo lên Google Classroom.",
    );
  }
  return {
    announcementId: data.id,
    alternateLink: data.alternateLink || "https://classroom.google.com",
  };
}

export async function listGoogleClassroomCourseWork(
  courseId: string,
  accessToken?: string | null,
): Promise<GoogleClassroomCourseWorkItem[]> {
  const token = requireWorkspaceToken(accessToken);
  const safeCourseId = encodeURIComponent(courseId.trim());
  const res = await fetch(
    `https://classroom.googleapis.com/v1/courses/${safeCourseId}/courseWork?pageSize=25`,
    {
      headers: { Authorization: `Bearer ${token}` },
    },
  );
  const data = (await res.json()) as {
    courseWork?: GoogleClassroomCourseWorkItem[];
    error?: { message?: string };
  };
  if (!res.ok) {
    throw new Error(data.error?.message || "Không thể tải danh sách bài tập Classroom.");
  }
  return Array.isArray(data.courseWork) ? data.courseWork : [];
}

export async function listGoogleClassroomSubmissions(
  courseId: string,
  courseWorkId: string,
  accessToken?: string | null,
): Promise<GoogleClassroomSubmissionItem[]> {
  const token = requireWorkspaceToken(accessToken);
  const safeCourseId = encodeURIComponent(courseId.trim());
  const safeWorkId = encodeURIComponent(courseWorkId.trim());
  const res = await fetch(
    `https://classroom.googleapis.com/v1/courses/${safeCourseId}/courseWork/${safeWorkId}/studentSubmissions?pageSize=100`,
    {
      headers: { Authorization: `Bearer ${token}` },
    },
  );
  const data = (await res.json()) as {
    studentSubmissions?: GoogleClassroomSubmissionItem[];
    error?: { message?: string };
  };
  if (!res.ok) {
    throw new Error(data.error?.message || "Không thể tải danh sách bài nộp trên Classroom.");
  }
  return Array.isArray(data.studentSubmissions) ? data.studentSubmissions : [];
}

export async function pushGradeToGoogleClassroom(
  params: {
    courseId: string;
    courseWorkId: string;
    submissionId: string;
    assignedGrade: number;
    draftGrade?: number;
    shouldReturn?: boolean;
  },
  accessToken?: string | null,
): Promise<void> {
  const token = requireWorkspaceToken(accessToken);
  const safeCourseId = encodeURIComponent(params.courseId.trim());
  const safeWorkId = encodeURIComponent(params.courseWorkId.trim());
  const safeSubId = encodeURIComponent(params.submissionId.trim());

  const patchRes = await fetch(
    `https://classroom.googleapis.com/v1/courses/${safeCourseId}/courseWork/${safeWorkId}/studentSubmissions/${safeSubId}?updateMask=draftGrade,assignedGrade`,
    {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        draftGrade: params.draftGrade ?? params.assignedGrade,
        assignedGrade: params.assignedGrade,
      }),
    },
  );
  if (!patchRes.ok) {
    const errJson = (await patchRes.json().catch(() => ({}))) as { error?: { message?: string } };
    const msg = errJson.error?.message || "";
    if (msg.toLowerCase().includes("developer") || patchRes.status === 403) {
      throw new Error(
        "Google Classroom chỉ cho phép đẩy điểm vào bài tập được giao từ Toán Khai Sáng (không ghi đè bài thầy tạo thủ công trực tiếp trên Classroom). Hãy dùng nút 'Phát đề lên Classroom' từ ứng dụng để đồng bộ điểm 2 chiều!",
      );
    }
    throw new Error(msg || "Không thể cập nhật điểm lên Google Classroom.");
  }

  if (params.shouldReturn) {
    const retRes = await fetch(
      `https://classroom.googleapis.com/v1/courses/${safeCourseId}/courseWork/${safeWorkId}/studentSubmissions/${safeSubId}:return`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({}),
      },
    );
    if (!retRes.ok) {
      const errJson = (await retRes.json().catch(() => ({}))) as { error?: { message?: string } };
      throw new Error(
        errJson.error?.message || "Đã ghi điểm nháp nhưng chưa thể trả bài (Return) trên Classroom.",
      );
    }
  }
}

const GC_SYNC_STORAGE_KEY = "toankhaisang:gc_sync_map:v1";

export function loadGoogleClassroomSyncMap(): GoogleClassroomSyncMap {
  try {
    const raw = window.localStorage.getItem(GC_SYNC_STORAGE_KEY);
    if (!raw) {
      return { classroomToCourse: {}, studentToGoogleUser: {}, assignmentToCourseWork: {} };
    }
    const parsed = JSON.parse(raw) as Partial<GoogleClassroomSyncMap>;
    return {
      classroomToCourse: parsed.classroomToCourse || {},
      studentToGoogleUser: parsed.studentToGoogleUser || {},
      assignmentToCourseWork: parsed.assignmentToCourseWork || {},
    };
  } catch {
    return { classroomToCourse: {}, studentToGoogleUser: {}, assignmentToCourseWork: {} };
  }
}

export function saveGoogleClassroomSyncMap(next: GoogleClassroomSyncMap): void {
  try {
    window.localStorage.setItem(GC_SYNC_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore quota errors
  }
}
