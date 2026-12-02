import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromCache,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from "firebase/firestore";
import { db, handleFirestoreError, OperationType } from "../lib/firebase";
import type {
  AcademicSemester,
  AdminAuditActionType,
  AdminAuditLogDoc,
  AdminRecordDoc,
  CanonicalQuestionDoc,
  ClassAssignmentDoc,
  ClassDiscussionDoc,
  ClassDiscussionReplyDoc,
  ClassroomDoc,
  ClassRosterMemberDoc,
  EnrolledClassRefDoc,
  ExamSubmissionDoc,
  ParentReportDoc,
  ParentReportReplyDoc,
  PeerHelpMessageDoc,
  PeerHelpTicketDoc,
  PersonaMode,
  PersonalVaultItemDoc,
  QuestionApprovalStatus,
  TargetStudentGroup,
  UserPrivateContactDoc,
  UserProfileDoc,
} from "../modules/vinatest/vinatest-types";
import {
  DEFAULT_FEATURE_ENTITLEMENTS,
  normalizeFeatureEntitlementConfig,
  type FeatureEntitlementConfig,
  type IdentityVerificationStatus,
  type MemberAccessStatus,
  type MemberPlanTier,
} from "../core/feature-entitlements";

export const ROOT_ADMIN_EMAIL = "toankhaisangadmin@gmail.com";
export const ROOT_ADMIN_EMAILS = [
  "toankhaisangadmin@gmail.com",
  "toankhaisang@gmail.com",
] as const;

function isFirestoreOfflineError(err: unknown): boolean {
  const code = (err as { code?: string })?.code || "";
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    code === "unavailable" ||
    code === "failed-precondition" ||
    msg.includes("client is offline") ||
    msg.includes("failed to get document") ||
    msg.includes("network") ||
    msg.includes("unavailable")
  );
}

function clampStr(val: string | undefined | null, max: number): string {
  return (val || "").trim().slice(0, max);
}

export function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 120);
  return cleaned || `id-${Date.now()}`;
}

export function generateShortId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return sanitizeId(`${prefix}-${Date.now()}-${rand}`);
}

// =============================================================================
// 1. USER PROFILE & PRIVATE CONTACT (PII ISOLATED)
// =============================================================================

export async function ensureUserProfile(params: {
  uid: string;
  displayName: string;
  email?: string | null;
  emailVerified?: boolean;
}): Promise<UserProfileDoc> {
  const userPath = `users/${params.uid}`;
  const ref = doc(db, "users", params.uid);
  const rootAdmin = Boolean(params.emailVerified && isRootAdminEmail(params.email));

  const buildDefaultProfile = (): UserProfileDoc => ({
    uid: params.uid,
    displayName: clampStr(params.displayName, 120) || "Thành viên Khai Sáng",
    personaMode: rootAdmin ? "teacher" : "student",
    stars: 0,
    xp: 0,
    mentorXp: 0,
    streakDays: 0,
    bestStreakDays: 0,
    freezeTokens: 0,
    todayStreakStatus: "NOT_STREAK",
    strongTopics: [],
    accountStatus: "active",
    accessStatus: rootAdmin ? "approved" : "pending",
    planTier: rootAdmin ? "paid" : "free",
    identityStatus: rootAdmin ? "verified" : "unverified",
    registrationCompleted: rootAdmin ? true : false,
    googleEmailVerified: Boolean(params.emailVerified),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const existing = snap.data() as UserProfileDoc;
      if (
        rootAdmin &&
        (existing.accessStatus !== "approved" ||
          existing.planTier !== "paid" ||
          !existing.registrationCompleted)
      ) {
        const patch: Partial<UserProfileDoc> = {
          accessStatus: "approved",
          planTier: "paid",
          identityStatus: "verified",
          registrationCompleted: true,
          googleEmailVerified: true,
          updatedAt: serverTimestamp(),
        };
        await setDoc(ref, patch, { merge: true }).catch(() => undefined);
        return { ...existing, ...patch };
      }
      return existing;
    }

    const profile = buildDefaultProfile();
    await setDoc(ref, profile);

    if (params.email) {
      const privRef = doc(db, "users", params.uid, "private", "contact");
      await setDoc(privRef, {
        uid: params.uid,
        email: clampStr(params.email, 200),
        phone: "",
        verificationDetail: "",
        nationalOrTeacherCode: "",
        parentEmail: "",
        parentZalo: "",
        parentMessenger: "",
        updatedAt: serverTimestamp(),
      });
    }

    return profile;
  } catch (err) {
    if (isFirestoreOfflineError(err)) {
      try {
        const cached = await getDocFromCache(ref);
        if (cached.exists()) {
          return cached.data() as UserProfileDoc;
        }
      } catch {
        // Cache empty; return safe local profile and retry sync silently
      }
      const fallbackProfile = buildDefaultProfile();
      void setDoc(ref, fallbackProfile, { merge: true }).catch(() => undefined);
      return fallbackProfile;
    }
    handleFirestoreError(err, OperationType.WRITE, userPath);
  }
}

export async function updateUserProfileFields(
  uid: string,
  fields: Partial<
    Pick<
      UserProfileDoc,
      | "displayName"
      | "personaMode"
      | "stars"
      | "xp"
      | "streakDays"
      | "bestStreakDays"
      | "freezeTokens"
      | "todayStreakStatus"
      | "strongTopics"
      | "themePreference"
      | "dailyMicroGoalCount"
      | "helpedCount"
    >
  >,
): Promise<void> {
  const path = `users/${uid}`;
  try {
    const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (fields.displayName !== undefined) payload.displayName = clampStr(fields.displayName, 120);
    if (fields.personaMode !== undefined) payload.personaMode = fields.personaMode;
    if (fields.stars !== undefined) payload.stars = Math.max(0, Math.min(1000000, fields.stars));
    if (fields.xp !== undefined) payload.xp = Math.max(0, Math.min(10000000, fields.xp));
    if (fields.streakDays !== undefined) payload.streakDays = Math.max(0, fields.streakDays);
    if (fields.bestStreakDays !== undefined) payload.bestStreakDays = Math.max(0, fields.bestStreakDays);
    if (fields.freezeTokens !== undefined) payload.freezeTokens = Math.max(0, fields.freezeTokens);
    if (fields.todayStreakStatus !== undefined) payload.todayStreakStatus = fields.todayStreakStatus;
    if (fields.strongTopics !== undefined) {
      payload.strongTopics = fields.strongTopics.slice(0, 10).map((t) => clampStr(t, 120));
    }
    if (fields.themePreference !== undefined) payload.themePreference = fields.themePreference;
    if (fields.dailyMicroGoalCount !== undefined) {
      payload.dailyMicroGoalCount = Math.min(50, Math.max(1, Math.round(fields.dailyMicroGoalCount)));
    }
    if (fields.helpedCount !== undefined) {
      payload.helpedCount = Math.min(100000, Math.max(0, Math.round(fields.helpedCount)));
    }
    await setDoc(doc(db, "users", uid), payload, { merge: true });
  } catch (err) {
    if (isFirestoreOfflineError(err)) {
      console.warn("[Firestore] Deferred profile update while offline:", path);
      return;
    }
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function getPrivateContact(uid: string): Promise<UserPrivateContactDoc | null> {
  const path = `users/${uid}/private/contact`;
  try {
    const snap = await getDoc(doc(db, "users", uid, "private", "contact"));
    return snap.exists() ? (snap.data() as UserPrivateContactDoc) : null;
  } catch (err) {
    if (isFirestoreOfflineError(err)) {
      return null;
    }
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function savePrivateContact(
  uid: string,
  contact: Partial<Omit<UserPrivateContactDoc, "uid" | "updatedAt">>,
): Promise<void> {
  const path = `users/${uid}/private/contact`;
  try {
    const ref = doc(db, "users", uid, "private", "contact");
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid,
        email: clampStr(contact.email, 200),
        phone: clampStr(contact.phone, 40),
        verificationDetail: clampStr(contact.verificationDetail, 500),
        nationalOrTeacherCode: clampStr(contact.nationalOrTeacherCode, 80),
        parentEmail: clampStr(contact.parentEmail, 200),
        parentZalo: clampStr(contact.parentZalo, 60),
        parentMessenger: clampStr(contact.parentMessenger, 120),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        email: clampStr(contact.email ?? snap.data().email, 200),
        phone: clampStr(contact.phone ?? snap.data().phone, 40),
        verificationDetail: clampStr(contact.verificationDetail ?? snap.data().verificationDetail, 500),
        nationalOrTeacherCode: clampStr(contact.nationalOrTeacherCode ?? snap.data().nationalOrTeacherCode, 80),
        parentEmail: clampStr(contact.parentEmail ?? snap.data().parentEmail, 200),
        parentZalo: clampStr(contact.parentZalo ?? snap.data().parentZalo, 60),
        parentMessenger: clampStr(contact.parentMessenger ?? snap.data().parentMessenger, 120),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function submitMemberRegistration(params: {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName: string;
  role: "student" | "teacher";
  schoolName: string;
  gradeOrSubject: string;
  phone: string;
  nationalOrTeacherCode: string;
  verificationDetail: string;
  identityNote?: string;
}): Promise<void> {
  if (!params.emailVerified) {
    throw new Error("Tài khoản Google chưa xác minh email (emailVerified).");
  }
  const userRef = doc(db, "users", params.uid);
  const snap = await getDoc(userRef);
  const existing = snap.exists() ? (snap.data() as UserProfileDoc) : null;
  if (existing?.accessStatus === "revoked") {
    throw new Error("Tài khoản này đã bị thu hồi quyền truy cập bởi Quản trị viên.");
  }

  const keepApproved = existing?.accessStatus === "approved";

  await updateDoc(userRef, {
    displayName: clampStr(params.displayName, 120),
    personaMode: params.role,
    registeredRole: params.role,
    schoolName: clampStr(params.schoolName, 160),
    gradeOrSubject: clampStr(params.gradeOrSubject, 120),
    identityNote: clampStr(params.identityNote || params.verificationDetail, 500),
    registrationCompleted: true,
    googleEmailVerified: true,
    registeredAt: serverTimestamp(),
    ...(keepApproved
      ? {}
      : {
          accessStatus: "pending",
          identityStatus: "pending_review",
        }),
    updatedAt: serverTimestamp(),
  });

  await savePrivateContact(params.uid, {
    email: clampStr(params.email, 200),
    phone: clampStr(params.phone, 40),
    nationalOrTeacherCode: clampStr(params.nationalOrTeacherCode, 80),
    verificationDetail: clampStr(params.verificationDetail, 500),
  });
}

export function subscribeCommunityHelpers(
  onUpdate: (users: UserProfileDoc[]) => void,
): Unsubscribe {
  const q = query(collection(db, "users"), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      onUpdate(snap.docs.map((d) => d.data() as UserProfileDoc));
    },
    (err) => handleFirestoreError(err, OperationType.LIST, "users"),
  );
}

// =============================================================================
// 2. CANONICAL QUESTION BANK (STANDARDIZED + REMIXED + TEACHER APPROVED)
// =============================================================================

export function subscribeCanonicalQuestions(
  uid: string,
  onUpdate: (questions: CanonicalQuestionDoc[]) => void,
): Unsubscribe {
  const approvedQ = query(
    collection(db, "questionBank"),
    where("approvalStatus", "==", "approved"),
    limit(150),
  );
  const myDraftQ = query(
    collection(db, "questionBank"),
    where("authorId", "==", uid),
    limit(150),
  );

  let approvedMap = new Map<string, CanonicalQuestionDoc>();
  let myMap = new Map<string, CanonicalQuestionDoc>();

  const emit = () => {
    const merged = new Map<string, CanonicalQuestionDoc>([...approvedMap, ...myMap]);
    onUpdate([...merged.values()]);
  };

  const unsub1 = onSnapshot(
    approvedQ,
    (snap) => {
      approvedMap = new Map(snap.docs.map((d) => [d.id, d.data() as CanonicalQuestionDoc]));
      emit();
    },
    (err) => handleFirestoreError(err, OperationType.LIST, "questionBank(approved)"),
  );

  const unsub2 = onSnapshot(
    myDraftQ,
    (snap) => {
      myMap = new Map(snap.docs.map((d) => [d.id, d.data() as CanonicalQuestionDoc]));
      emit();
    },
    (err) => handleFirestoreError(err, OperationType.LIST, "questionBank(author)"),
  );

  return () => {
    unsub1();
    unsub2();
  };
}

export async function saveQuestionToCanonicalBank(
  q: Omit<CanonicalQuestionDoc, "createdAt" | "updatedAt">,
): Promise<string> {
  const id = sanitizeId(q.id || generateShortId("q"));
  const path = `questionBank/${id}`;
  try {
    const payload: Record<string, unknown> = {
      id,
      authorId: q.authorId,
      authorName: clampStr(q.authorName, 120) || "Giáo viên",
      subjectId: clampStr(q.subjectId, 40) || "math",
      topicId: clampStr(q.topicId, 80) || "general",
      format: q.format || "mcq",
      questionType: q.questionType || "calculation",
      difficulty: q.difficulty || "thong_hieu",
      grade: clampStr(q.grade, 20) || "GRADE_12",
      chapter: clampStr(q.chapter, 200),
      topic: clampStr(q.topic, 200),
      questionCategory: clampStr(q.questionCategory, 200),
      crossTopics: (q.crossTopics || []).slice(0, 6).map((t) => clampStr(t, 120)),
      parentQuestionId: clampStr(q.parentQuestionId, 128),
      content: clampStr(q.content, 8000),
      options: (q.options || []).slice(0, 4),
      correctOptionId: q.correctOptionId || "",
      statements: (q.statements || []).slice(0, 4),
      shortAnswerValue: clampStr(q.shortAnswerValue, 80),
      explanation: clampStr(q.explanation, 12000),
      structuredExplanation: q.structuredExplanation || {
        givenInfo: "",
        conceptHint: "",
        stepByStep: clampStr(q.explanation, 4000),
        commonTrap: "",
      },
      approvalStatus: q.approvalStatus || "draft",
      approvedBy: clampStr(q.approvedBy, 120),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, "questionBank", id), payload);
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function approveCanonicalQuestion(
  questionId: string,
  approverName: string,
): Promise<void> {
  const path = `questionBank/${questionId}`;
  try {
    await updateDoc(doc(db, "questionBank", questionId), {
      approvalStatus: "approved",
      approvedBy: clampStr(approverName, 120),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// =============================================================================
// 3. CLASSROOMS BY ACADEMIC YEAR & SEMESTER + ATOMIC JOIN
// =============================================================================

export async function createTeacherClassroom(params: {
  teacherId: string;
  teacherName: string;
  name: string;
  academicYear: string;
  semester: AcademicSemester;
  grade: number;
  subjects: string[];
}): Promise<ClassroomDoc> {
  const id = generateShortId("cls");
  const code = sanitizeId(
    `KS${params.grade}${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
  );
  const batch = writeBatch(db);

  const classroomData: ClassroomDoc = {
    id,
    teacherId: params.teacherId,
    teacherName: clampStr(params.teacherName, 120) || "Giáo viên",
    name: clampStr(params.name, 160),
    code,
    academicYear: clampStr(params.academicYear, 24) || "2025-2026",
    semester: params.semester,
    grade: Math.min(12, Math.max(9, params.grade)),
    subjects: params.subjects.slice(0, 8).map((s) => clampStr(s, 40)),
    memberCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  batch.set(doc(db, "classrooms", id), classroomData);
  batch.set(doc(db, "classCodes", code), {
    code,
    classroomId: id,
    teacherId: params.teacherId,
    className: classroomData.name,
    academicYear: classroomData.academicYear,
    semester: classroomData.semester,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return classroomData;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `classrooms/${id}`);
  }
}

export async function joinClassroomByCode(params: {
  code: string;
  studentId: string;
  studentName: string;
  parentEmail?: string;
  parentZalo?: string;
  parentMessenger?: string;
}): Promise<{ classroomId: string; className: string }> {
  const cleanCode = sanitizeId(params.code.trim().toUpperCase());
  const codePath = `classCodes/${cleanCode}`;
  try {
    const codeSnap = await getDoc(doc(db, "classCodes", cleanCode));
    if (!codeSnap.exists()) {
      throw new Error(`Không tìm thấy lớp học với mã "${cleanCode}".`);
    }
    const lookup = codeSnap.data() as {
      classroomId: string;
      className: string;
      academicYear?: string;
      semester?: string;
    };
    const classroomSnap = await getDoc(doc(db, "classrooms", lookup.classroomId));
    if (!classroomSnap.exists()) {
      throw new Error("Lớp học này không còn tồn tại.");
    }
    const classroom = classroomSnap.data() as ClassroomDoc;

    const existingRoster = await getDoc(
      doc(db, "classrooms", lookup.classroomId, "roster", params.studentId),
    );
    if (existingRoster.exists()) {
      return { classroomId: lookup.classroomId, className: lookup.className };
    }

    const batch = writeBatch(db);
    batch.set(doc(db, "classrooms", lookup.classroomId, "roster", params.studentId), {
      studentId: params.studentId,
      studentName: clampStr(params.studentName, 120) || "Học sinh",
      targetGroup: "Chính khóa",
      parentEmail: clampStr(params.parentEmail, 200),
      parentZalo: clampStr(params.parentZalo, 60),
      parentMessenger: clampStr(params.parentMessenger, 120),
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, "users", params.studentId, "enrolledClasses", lookup.classroomId), {
      classroomId: lookup.classroomId,
      className: classroom.name,
      code: classroom.code,
      academicYear: classroom.academicYear,
      semester: classroom.semester,
      teacherName: classroom.teacherName,
      joinedAt: serverTimestamp(),
    });
    batch.update(doc(db, "classrooms", lookup.classroomId), {
      memberCount: (classroom.memberCount || 0) + 1,
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    return { classroomId: lookup.classroomId, className: classroom.name };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, codePath);
  }
}

export function subscribeTeacherClassrooms(
  teacherId: string,
  onUpdate: (classes: ClassroomDoc[]) => void,
): Unsubscribe {
  const q = query(collection(db, "classrooms"), where("teacherId", "==", teacherId));
  return onSnapshot(
    q,
    (snap) => {
      onUpdate(snap.docs.map((d) => d.data() as ClassroomDoc));
    },
    (err) => handleFirestoreError(err, OperationType.LIST, "classrooms"),
  );
}

export function subscribeEnrolledClasses(
  uid: string,
  onUpdate: (refs: EnrolledClassRefDoc[]) => void,
): Unsubscribe {
  const q = collection(db, "users", uid, "enrolledClasses");
  return onSnapshot(
    q,
    (snap) => {
      onUpdate(snap.docs.map((d) => d.data() as EnrolledClassRefDoc));
    },
    (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/enrolledClasses`),
  );
}

export async function fetchClassroomById(classroomId: string): Promise<ClassroomDoc | null> {
  const path = `classrooms/${classroomId}`;
  try {
    const snap = await getDoc(doc(db, "classrooms", classroomId));
    return snap.exists() ? (snap.data() as ClassroomDoc) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export function subscribeClassroomRoster(
  classroomId: string,
  onUpdate: (members: ClassRosterMemberDoc[]) => void,
): Unsubscribe {
  const q = collection(db, "classrooms", classroomId, "roster");
  return onSnapshot(
    q,
    (snap) => {
      onUpdate(snap.docs.map((d) => d.data() as ClassRosterMemberDoc));
    },
    (err) => handleFirestoreError(err, OperationType.LIST, `classrooms/${classroomId}/roster`),
  );
}

export async function updateRosterMemberByTeacher(
  classroomId: string,
  studentId: string,
  updates: {
    studentName: string;
    targetGroup: TargetStudentGroup;
    parentEmail?: string;
    parentZalo?: string;
    parentMessenger?: string;
  },
): Promise<void> {
  const path = `classrooms/${classroomId}/roster/${studentId}`;
  try {
    await updateDoc(doc(db, "classrooms", classroomId, "roster", studentId), {
      studentName: clampStr(updates.studentName, 120),
      targetGroup: updates.targetGroup,
      parentEmail: clampStr(updates.parentEmail, 200),
      parentZalo: clampStr(updates.parentZalo, 60),
      parentMessenger: clampStr(updates.parentMessenger, 120),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function importGoogleClassroomRosterToClass(params: {
  classroomId: string;
  students: Array<{
    googleUserId: string;
    fullName: string;
    guardianEmail?: string;
  }>;
}): Promise<{ addedCount: number; updatedCount: number }> {
  const path = `classrooms/${params.classroomId}/roster`;
  try {
    const clsSnap = await getDoc(doc(db, "classrooms", params.classroomId));
    if (!clsSnap.exists()) {
      throw new Error("Không tìm thấy lớp học đích trong hệ thống.");
    }
    const existingSnap = await getDocs(collection(db, path));
    const existingIds = new Set(existingSnap.docs.map((d) => d.id));

    let addedCount = 0;
    let updatedCount = 0;
    const chunks: Array<typeof params.students> = [];
    for (let i = 0; i < params.students.length; i += 400) {
      chunks.push(params.students.slice(i, i + 400));
    }

    for (const chunk of chunks) {
      const batch = writeBatch(db);
      for (const st of chunk) {
        const studentId = sanitizeId(`gc_${st.googleUserId}`);
        const ref = doc(db, "classrooms", params.classroomId, "roster", studentId);
        if (existingIds.has(studentId)) {
          batch.update(ref, {
            studentName: clampStr(st.fullName, 120) || "Học sinh Classroom",
            ...(st.guardianEmail ? { parentEmail: clampStr(st.guardianEmail, 200) } : {}),
            updatedAt: serverTimestamp(),
          });
          updatedCount += 1;
        } else {
          batch.set(ref, {
            studentId,
            studentName: clampStr(st.fullName, 120) || "Học sinh Classroom",
            targetGroup: "Chính khóa",
            parentEmail: clampStr(st.guardianEmail, 200),
            parentZalo: "",
            parentMessenger: "",
            joinedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          existingIds.add(studentId);
          addedCount += 1;
        }
      }
      await batch.commit();
    }

    const totalMemberCount = Math.min(500, existingIds.size);
    await updateDoc(doc(db, "classrooms", params.classroomId), {
      memberCount: totalMemberCount,
      updatedAt: serverTimestamp(),
    });

    return { addedCount, updatedCount };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export function subscribeClassroomAssignments(
  classroomId: string,
  onUpdate: (assignments: ClassAssignmentDoc[]) => void,
): Unsubscribe {
  const q = collection(db, "classrooms", classroomId, "assignments");
  return onSnapshot(
    q,
    (snap) => {
      onUpdate(snap.docs.map((d) => d.data() as ClassAssignmentDoc));
    },
    (err) =>
      handleFirestoreError(err, OperationType.LIST, `classrooms/${classroomId}/assignments`),
  );
}

export async function createClassAssignment(
  params: Omit<ClassAssignmentDoc, "id" | "createdAt" | "updatedAt">,
): Promise<string> {
  const id = generateShortId("asg");
  const path = `classrooms/${params.classroomId}/assignments/${id}`;
  try {
    await setDoc(doc(db, "classrooms", params.classroomId, "assignments", id), {
      id,
      classroomId: params.classroomId,
      teacherId: params.teacherId,
      title: clampStr(params.title, 200),
      subjectId: clampStr(params.subjectId, 40),
      targetGroup: params.targetGroup,
      questionIds: params.questionIds.slice(0, 60),
      durationMinutes: Math.min(240, Math.max(5, params.durationMinutes)),
      dueDate: clampStr(params.dueDate, 40),
      gradingMode: params.gradingMode,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export function subscribeClassroomDiscussions(
  classroomId: string,
  onUpdate: (discussions: ClassDiscussionDoc[]) => void,
): Unsubscribe {
  const q = collection(db, "classrooms", classroomId, "discussions");
  return onSnapshot(
    q,
    (snap) => {
      onUpdate(snap.docs.map((d) => d.data() as ClassDiscussionDoc));
    },
    (err) =>
      handleFirestoreError(err, OperationType.LIST, `classrooms/${classroomId}/discussions`),
  );
}

export async function postClassroomDiscussion(params: {
  classroomId: string;
  authorId: string;
  authorAlias: string;
  isAnonymous: boolean;
  content: string;
}): Promise<void> {
  const id = generateShortId("disc");
  const path = `classrooms/${params.classroomId}/discussions/${id}`;
  try {
    await setDoc(doc(db, "classrooms", params.classroomId, "discussions", id), {
      id,
      classroomId: params.classroomId,
      authorId: params.authorId,
      authorAlias: clampStr(params.authorAlias, 120),
      isAnonymous: params.isAnonymous,
      content: clampStr(params.content, 4000),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function fetchDiscussionReplies(
  classroomId: string,
  discussionId: string,
): Promise<ClassDiscussionReplyDoc[]> {
  const path = `classrooms/${classroomId}/discussions/${discussionId}/replies`;
  try {
    const snap = await getDocs(collection(db, path));
    return snap.docs.map((d) => d.data() as ClassDiscussionReplyDoc);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function postDiscussionReply(params: {
  classroomId: string;
  discussionId: string;
  authorId: string;
  authorName: string;
  isTeacher: boolean;
  content: string;
}): Promise<void> {
  const id = generateShortId("rep");
  const path = `classrooms/${params.classroomId}/discussions/${params.discussionId}/replies/${id}`;
  try {
    await setDoc(doc(db, path), {
      id,
      authorId: params.authorId,
      authorName: clampStr(params.authorName, 120),
      isTeacher: params.isTeacher,
      content: clampStr(params.content, 4000),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

// =============================================================================
// 4. HYBRID SUBMISSIONS (AUTO + AI RUBRIC + TEACHER OFFICIAL GRADING)
// =============================================================================

export function subscribeSubmissionsForRole(
  uid: string,
  mode: PersonaMode,
  onUpdate: (items: ExamSubmissionDoc[]) => void,
): Unsubscribe {
  const field = mode === "teacher" ? "teacherId" : "studentId";
  const q = query(collection(db, "submissions"), where(field, "==", uid));
  return onSnapshot(
    q,
    (snap) => {
      onUpdate(snap.docs.map((d) => d.data() as ExamSubmissionDoc));
    },
    (err) => handleFirestoreError(err, OperationType.LIST, "submissions"),
  );
}

export async function createExamSubmission(
  params: Omit<ExamSubmissionDoc, "id" | "submittedAt" | "updatedAt">,
): Promise<string> {
  const id = generateShortId("sub");
  const path = `submissions/${id}`;
  try {
    await setDoc(doc(db, "submissions", id), {
      id,
      classroomId: params.classroomId,
      assignmentId: params.assignmentId,
      studentId: params.studentId,
      studentName: clampStr(params.studentName, 120),
      teacherId: params.teacherId,
      subjectId: clampStr(params.subjectId, 40),
      title: clampStr(params.title, 200),
      answersMap: params.answersMap || {},
      tfAnswersMap: params.tfAnswersMap || {},
      shortAnswersMap: params.shortAnswersMap || {},
      essayExplanation: clampStr(params.essayExplanation, 6000),
      autoScore10: Math.min(10, Math.max(0, params.autoScore10)),
      totalQuestions: Math.max(1, params.totalQuestions),
      correctCount: Math.max(0, params.correctCount),
      aiGradingStatus: params.aiGradingStatus || "none",
      ...(params.aiScore10 !== undefined ? { aiScore10: params.aiScore10 } : {}),
      ...(params.aiFeedback ? { aiFeedback: clampStr(params.aiFeedback, 6000) } : {}),
      teacherReviewStatus: params.teacherReviewStatus === "requested" ? "requested" : "none",
      finalScore10: Math.min(10, Math.max(0, params.finalScore10)),
      submittedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateSubmissionByStudent(
  submissionId: string,
  updates: {
    aiGradingStatus?: "none" | "completed";
    aiScore10?: number;
    aiFeedback?: string;
    teacherReviewStatus?: "none" | "requested";
    essayExplanation?: string;
  },
): Promise<void> {
  const path = `submissions/${submissionId}`;
  try {
    const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.aiGradingStatus !== undefined) payload.aiGradingStatus = updates.aiGradingStatus;
    if (updates.aiScore10 !== undefined) {
      payload.aiScore10 = Math.min(10, Math.max(0, updates.aiScore10));
    }
    if (updates.aiFeedback !== undefined) payload.aiFeedback = clampStr(updates.aiFeedback, 6000);
    if (updates.teacherReviewStatus !== undefined) {
      payload.teacherReviewStatus = updates.teacherReviewStatus;
    }
    if (updates.essayExplanation !== undefined) {
      payload.essayExplanation = clampStr(updates.essayExplanation, 6000);
    }
    await updateDoc(doc(db, "submissions", submissionId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function gradeSubmissionByTeacher(
  submissionId: string,
  teacherScore10: number,
  teacherFeedback: string,
): Promise<void> {
  const path = `submissions/${submissionId}`;
  const cleanScore = Math.min(10, Math.max(0, Number(teacherScore10.toFixed(2))));
  try {
    await updateDoc(doc(db, "submissions", submissionId), {
      teacherReviewStatus: "graded",
      teacherScore10: cleanScore,
      finalScore10: cleanScore,
      teacherFeedback: clampStr(teacherFeedback, 4000),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// =============================================================================
// 5. STUDENT PERSONAL VAULT & PEER HELP MARKETPLACE
// =============================================================================

export function subscribePersonalVault(
  uid: string,
  onUpdate: (items: PersonalVaultItemDoc[]) => void,
): Unsubscribe {
  const q = collection(db, "users", uid, "personalVault");
  return onSnapshot(
    q,
    (snap) => {
      onUpdate(snap.docs.map((d) => d.data() as PersonalVaultItemDoc));
    },
    (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/personalVault`),
  );
}

export async function savePersonalVaultItem(
  uid: string,
  item: Omit<PersonalVaultItemDoc, "id" | "ownerId" | "createdAt" | "updatedAt">,
): Promise<string> {
  const id = generateShortId("vault");
  const path = `users/${uid}/personalVault/${id}`;
  try {
    await setDoc(doc(db, path), {
      id,
      ownerId: uid,
      itemType: item.itemType,
      title: clampStr(item.title, 200),
      ...(item.questionId ? { questionId: clampStr(item.questionId, 128) } : {}),
      ...(item.questionIds ? { questionIds: item.questionIds.slice(0, 50) } : {}),
      note: clampStr(item.note, 2000),
      mastered: Boolean(item.mastered),
      reviewStage: Math.min(4, Math.max(0, item.reviewStage ?? 0)),
      nextReviewAt: item.nextReviewAt ?? Date.now() + 86_400_000,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

const SPACED_INTERVAL_DAYS = [1, 3, 7, 14, 30];

export async function recordVaultReviewProgress(
  uid: string,
  itemId: string,
  currentStage: number,
  remembered: boolean,
): Promise<{ nextStage: number; nextReviewAt: number }> {
  const path = `users/${uid}/personalVault/${itemId}`;
  const nextStage = remembered ? Math.min(4, Math.max(0, currentStage + 1)) : 0;
  const days = SPACED_INTERVAL_DAYS[nextStage] ?? 1;
  const nextReviewAt = Date.now() + days * 86_400_000;
  try {
    await updateDoc(doc(db, path), {
      reviewStage: nextStage,
      nextReviewAt,
      mastered: nextStage >= 4,
      updatedAt: serverTimestamp(),
    });
    return { nextStage, nextReviewAt };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function toggleVaultMastered(
  uid: string,
  itemId: string,
  mastered: boolean,
): Promise<void> {
  const path = `users/${uid}/personalVault/${itemId}`;
  try {
    await updateDoc(doc(db, path), {
      mastered,
      reviewStage: mastered ? 4 : 0,
      nextReviewAt: Date.now() + (mastered ? 30 : 1) * 86_400_000,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteVaultItem(uid: string, itemId: string): Promise<void> {
  const path = `users/${uid}/personalVault/${itemId}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export function subscribeHelpTickets(onUpdate: (tickets: PeerHelpTicketDoc[]) => void): Unsubscribe {
  const q = query(
    collection(db, "helpTickets"),
    where("status", "in", ["open", "in_progress", "resolved"]),
    limit(60),
  );
  return onSnapshot(
    q,
    (snap) => {
      onUpdate(snap.docs.map((d) => d.data() as PeerHelpTicketDoc));
    },
    (err) => handleFirestoreError(err, OperationType.LIST, "helpTickets"),
  );
}

export async function createHelpTicket(
  params: Omit<PeerHelpTicketDoc, "id" | "status" | "createdAt" | "updatedAt">,
): Promise<string> {
  const id = generateShortId("help");
  const path = `helpTickets/${id}`;
  try {
    await setDoc(doc(db, "helpTickets", id), {
      id,
      requesterId: params.requesterId,
      requesterName: clampStr(params.requesterName, 120),
      ...(params.classroomId ? { classroomId: clampStr(params.classroomId, 128) } : {}),
      subjectId: clampStr(params.subjectId, 40),
      questionId: clampStr(params.questionId, 128),
      questionContent: clampStr(params.questionContent, 4000),
      studentAttemptNote: clampStr(params.studentAttemptNote, 2000),
      targetHelperType: params.targetHelperType || "any",
      status: "open",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function claimHelpTicket(
  ticketId: string,
  helperId: string,
  helperName: string,
): Promise<void> {
  const path = `helpTickets/${ticketId}`;
  try {
    await updateDoc(doc(db, "helpTickets", ticketId), {
      status: "in_progress",
      assignedHelperId: helperId,
      assignedHelperName: clampStr(helperName, 120),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function resolveHelpTicket(ticketId: string, helpfulRating = 5): Promise<void> {
  const path = `helpTickets/${ticketId}`;
  try {
    await updateDoc(doc(db, "helpTickets", ticketId), {
      status: "resolved",
      helpfulRating: Math.min(5, Math.max(1, helpfulRating)),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export function subscribeHelpMessages(
  ticketId: string,
  onUpdate: (msgs: PeerHelpMessageDoc[]) => void,
): Unsubscribe {
  const q = collection(db, "helpTickets", ticketId, "messages");
  return onSnapshot(
    q,
    (snap) => {
      onUpdate(snap.docs.map((d) => d.data() as PeerHelpMessageDoc));
    },
    (err) => handleFirestoreError(err, OperationType.LIST, `helpTickets/${ticketId}/messages`),
  );
}

export async function sendHelpMessage(params: {
  ticketId: string;
  senderId: string;
  senderName: string;
  senderRole: "requester" | "helper" | "teacher";
  content: string;
}): Promise<void> {
  const id = generateShortId("hmsg");
  const path = `helpTickets/${params.ticketId}/messages/${id}`;
  try {
    await setDoc(doc(db, path), {
      id,
      senderId: params.senderId,
      senderName: clampStr(params.senderName, 120),
      senderRole: params.senderRole,
      content: clampStr(params.content, 4000),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

// =============================================================================
// 6. PARENT REPORTS (EMAIL / ZALO / MESSENGER)
// =============================================================================

export async function createParentReport(
  params: Omit<ParentReportDoc, "id" | "createdAt">,
): Promise<string> {
  const id = generateShortId("rep");
  const path = `parentReports/${id}`;
  try {
    await setDoc(doc(db, "parentReports", id), {
      id,
      teacherId: params.teacherId,
      teacherName: clampStr(params.teacherName, 120),
      classroomId: params.classroomId,
      classroomName: clampStr(params.classroomName, 160),
      studentId: params.studentId,
      studentName: clampStr(params.studentName, 120),
      academicYear: clampStr(params.academicYear, 24),
      semester: clampStr(params.semester, 32),
      avgScore10: Math.min(10, Math.max(0, params.avgScore10)),
      completedCount: Math.max(0, params.completedCount),
      strengths: clampStr(params.strengths, 1000),
      weaknesses: clampStr(params.weaknesses, 1000),
      teacherComment: clampStr(params.teacherComment, 3000),
      sentChannels: params.sentChannels.slice(0, 5),
      createdAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function getParentReportById(reportId: string): Promise<ParentReportDoc | null> {
  const path = `parentReports/${reportId}`;
  try {
    const snap = await getDoc(doc(db, "parentReports", reportId));
    return snap.exists() ? (snap.data() as ParentReportDoc) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function markReportChannelSent(
  reportId: string,
  sentChannels: Array<"email" | "zalo" | "messenger" | "web_link">,
): Promise<void> {
  const path = `parentReports/${reportId}`;
  try {
    await updateDoc(doc(db, "parentReports", reportId), {
      sentChannels: sentChannels.slice(0, 5),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export function subscribeTeacherParentReports(
  teacherId: string,
  onUpdate: (reports: ParentReportDoc[]) => void,
): Unsubscribe {
  const q = query(
    collection(db, "parentReports"),
    where("teacherId", "==", teacherId),
    limit(60),
  );
  return onSnapshot(
    q,
    (snap) => {
      onUpdate(snap.docs.map((d) => d.data() as ParentReportDoc));
    },
    (err) => handleFirestoreError(err, OperationType.LIST, "parentReports"),
  );
}

export async function submitParentReportReply(params: {
  reportId: string;
  parentName: string;
  message: string;
}): Promise<string> {
  const replyId = generateShortId("prep");
  const path = `parentReports/${params.reportId}/replies/${replyId}`;
  try {
    await setDoc(doc(db, "parentReports", params.reportId, "replies", replyId), {
      id: replyId,
      reportId: params.reportId,
      parentName: clampStr(params.parentName, 80) || "Phụ huynh học sinh",
      message: clampStr(params.message, 1500),
      acknowledgedByTeacher: false,
      createdAt: serverTimestamp(),
    });
    return replyId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export function subscribeParentReportReplies(
  reportId: string,
  onUpdate: (replies: ParentReportReplyDoc[]) => void,
): Unsubscribe {
  const q = query(collection(db, "parentReports", reportId, "replies"), limit(20));
  return onSnapshot(
    q,
    (snap) => {
      onUpdate(snap.docs.map((d) => d.data() as ParentReportReplyDoc));
    },
    (err) => handleFirestoreError(err, OperationType.LIST, `parentReports/${reportId}/replies`),
  );
}

export async function acknowledgeParentReportReply(
  reportId: string,
  replyId: string,
): Promise<void> {
  const path = `parentReports/${reportId}/replies/${replyId}`;
  try {
    await updateDoc(doc(db, "parentReports", reportId, "replies", replyId), {
      acknowledgedByTeacher: true,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// =============================================================================
// 7. EXECUTIVE ADMIN GOVERNANCE, RBAC, TRIAGE & AUDIT TRAIL
// =============================================================================

export interface AdminActorContext {
  uid: string;
  displayName: string;
  email: string;
}

export function isRootAdminEmail(email?: string | null): boolean {
  const normalized = (email || "").trim().toLowerCase();
  return (ROOT_ADMIN_EMAILS as readonly string[]).includes(normalized);
}

export function isVerifiedRootAdmin(
  user?: { email?: string | null; emailVerified?: boolean | null } | null,
): boolean {
  return Boolean(user?.emailVerified && isRootAdminEmail(user?.email));
}

export function subscribeAdminRecord(
  uid: string,
  onUpdate: (hasAdminRecord: boolean) => void,
): Unsubscribe {
  return onSnapshot(
    doc(db, "admins", uid),
    (snap) => onUpdate(snap.exists()),
    () => onUpdate(false),
  );
}

export function subscribeAllAdminsForAdmin(
  onUpdate: (admins: AdminRecordDoc[]) => void,
): Unsubscribe {
  const q = query(collection(db, "admins"), limit(50));
  return onSnapshot(
    q,
    (snap) => onUpdate(snap.docs.map((d) => d.data() as AdminRecordDoc)),
    (err) => handleFirestoreError(err, OperationType.LIST, "admins"),
  );
}

export function subscribeAllUsersForAdmin(
  onUpdate: (users: UserProfileDoc[]) => void,
): Unsubscribe {
  const q = query(collection(db, "users"), limit(300));
  return onSnapshot(
    q,
    (snap) => onUpdate(snap.docs.map((d) => d.data() as UserProfileDoc)),
    (err) => handleFirestoreError(err, OperationType.LIST, "users(admin)"),
  );
}

export function subscribeAllClassroomsForAdmin(
  onUpdate: (classes: ClassroomDoc[]) => void,
): Unsubscribe {
  const q = query(collection(db, "classrooms"), limit(200));
  return onSnapshot(
    q,
    (snap) => onUpdate(snap.docs.map((d) => d.data() as ClassroomDoc)),
    (err) => handleFirestoreError(err, OperationType.LIST, "classrooms(admin)"),
  );
}

export function subscribeAllSubmissionsForAdmin(
  onUpdate: (subs: ExamSubmissionDoc[]) => void,
): Unsubscribe {
  const q = query(collection(db, "submissions"), limit(400));
  return onSnapshot(
    q,
    (snap) => onUpdate(snap.docs.map((d) => d.data() as ExamSubmissionDoc)),
    (err) => handleFirestoreError(err, OperationType.LIST, "submissions(admin)"),
  );
}

export function subscribeAllCanonicalQuestionsForAdmin(
  onUpdate: (questions: CanonicalQuestionDoc[]) => void,
): Unsubscribe {
  const q = query(collection(db, "questionBank"), limit(400));
  return onSnapshot(
    q,
    (snap) => onUpdate(snap.docs.map((d) => d.data() as CanonicalQuestionDoc)),
    (err) => handleFirestoreError(err, OperationType.LIST, "questionBank(admin)"),
  );
}

export function subscribeAllParentReportsForAdmin(
  onUpdate: (reports: ParentReportDoc[]) => void,
): Unsubscribe {
  const q = query(collection(db, "parentReports"), limit(200));
  return onSnapshot(
    q,
    (snap) => onUpdate(snap.docs.map((d) => d.data() as ParentReportDoc)),
    (err) => handleFirestoreError(err, OperationType.LIST, "parentReports(admin)"),
  );
}

export function subscribeAdminAuditLogs(
  onUpdate: (logs: AdminAuditLogDoc[]) => void,
): Unsubscribe {
  const q = query(collection(db, "adminAuditLogs"), limit(150));
  return onSnapshot(
    q,
    (snap) => onUpdate(snap.docs.map((d) => d.data() as AdminAuditLogDoc)),
    (err) => handleFirestoreError(err, OperationType.LIST, "adminAuditLogs"),
  );
}

export async function logAdminAction(params: {
  actor: AdminActorContext;
  actionType: AdminAuditActionType;
  targetType: AdminAuditLogDoc["targetType"];
  targetId: string;
  summary: string;
}): Promise<void> {
  const id = generateShortId("alog");
  const path = `adminAuditLogs/${id}`;
  try {
    await setDoc(doc(db, "adminAuditLogs", id), {
      id,
      actorId: params.actor.uid,
      actorName: clampStr(params.actor.displayName, 120) || "Quản trị viên",
      actorEmail: clampStr(params.actor.email, 200),
      actionType: params.actionType,
      targetType: params.targetType,
      targetId: clampStr(params.targetId, 128) || "system",
      summary: clampStr(params.summary, 500),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function adminUpdateUserGovernance(params: {
  targetUid: string;
  targetName: string;
  personaMode?: PersonaMode;
  accountStatus?: "active" | "suspended";
  actor: AdminActorContext;
}): Promise<void> {
  const path = `users/${params.targetUid}`;
  try {
    const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
    const changes: string[] = [];
    if (params.personaMode !== undefined) {
      payload.personaMode = params.personaMode;
      changes.push(`vai trò -> ${params.personaMode}`);
    }
    if (params.accountStatus !== undefined) {
      payload.accountStatus = params.accountStatus;
      changes.push(`trạng thái -> ${params.accountStatus}`);
    }
    await updateDoc(doc(db, "users", params.targetUid), payload);
    await logAdminAction({
      actor: params.actor,
      actionType: params.accountStatus !== undefined ? "user_status" : "role_change",
      targetType: "user",
      targetId: params.targetUid,
      summary: `Cập nhật ${params.targetName}: ${changes.join(", ")}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function adminSetAdminRole(params: {
  targetUid: string;
  targetDisplayName: string;
  targetEmail: string;
  grant: boolean;
  actor: AdminActorContext;
}): Promise<void> {
  const path = `admins/${params.targetUid}`;
  try {
    if (!params.grant) {
      if (isRootAdminEmail(params.targetEmail)) {
        throw new Error("Không thể thu hồi quyền Quản trị viên Gốc của hệ thống.");
      }
      await deleteDoc(doc(db, "admins", params.targetUid));
    } else {
      await setDoc(doc(db, "admins", params.targetUid), {
        uid: params.targetUid,
        email: clampStr(params.targetEmail || `${params.targetUid}@toankhaisang.app`, 200),
        displayName: clampStr(params.targetDisplayName, 120) || "Quản trị viên",
        grantedBy: params.actor.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await logAdminAction({
      actor: params.actor,
      actionType: "admin_grant",
      targetType: "user",
      targetId: params.targetUid,
      summary: `${params.grant ? "Cấp" : "Thu hồi"} quyền Quản trị viên cho ${params.targetDisplayName}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function adminUpdateQuestionApproval(params: {
  questionId: string;
  approvalStatus: QuestionApprovalStatus;
  actor: AdminActorContext;
}): Promise<void> {
  const path = `questionBank/${params.questionId}`;
  try {
    await updateDoc(doc(db, "questionBank", params.questionId), {
      approvalStatus: params.approvalStatus,
      approvedBy:
        params.approvalStatus === "approved"
          ? clampStr(params.actor.displayName, 120)
          : "",
      updatedAt: serverTimestamp(),
    });
    await logAdminAction({
      actor: params.actor,
      actionType: "question_review",
      targetType: "question",
      targetId: params.questionId,
      summary:
        params.approvalStatus === "approved"
          ? `Phê duyệt câu hỏi chuẩn #${params.questionId}`
          : `Thu hồi phê duyệt câu hỏi về Bản nháp #${params.questionId}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function adminDeleteQuestionFromBank(params: {
  questionId: string;
  actor: AdminActorContext;
}): Promise<void> {
  const path = `questionBank/${params.questionId}`;
  try {
    await deleteDoc(doc(db, "questionBank", params.questionId));
    await logAdminAction({
      actor: params.actor,
      actionType: "question_review",
      targetType: "question",
      targetId: params.questionId,
      summary: `Xóa câu hỏi khỏi Kho dữ liệu Cloud #${params.questionId}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function adminTriageHelpTicket(params: {
  ticketId: string;
  status: "open" | "in_progress" | "resolved";
  assignedHelperId?: string;
  assignedHelperName?: string;
  helpfulRating?: number;
  actor: AdminActorContext;
}): Promise<void> {
  const path = `helpTickets/${params.ticketId}`;
  try {
    const payload: Record<string, unknown> = {
      status: params.status,
      updatedAt: serverTimestamp(),
    };
    if (params.assignedHelperId !== undefined) {
      payload.assignedHelperId = clampStr(params.assignedHelperId, 128);
    }
    if (params.assignedHelperName !== undefined) {
      payload.assignedHelperName = clampStr(params.assignedHelperName, 120);
    }
    if (params.helpfulRating !== undefined) {
      payload.helpfulRating = Math.min(5, Math.max(0, params.helpfulRating));
    }
    await updateDoc(doc(db, "helpTickets", params.ticketId), payload);
    await logAdminAction({
      actor: params.actor,
      actionType: "ticket_triage",
      targetType: "ticket",
      targetId: params.ticketId,
      summary: `Điều phối phiếu hỗ trợ #${params.ticketId} -> ${params.status}${params.assignedHelperName ? ` (Giao cho: ${params.assignedHelperName})` : ""}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function adminReviewMemberAccess(params: {
  targetUid: string;
  targetName: string;
  accessStatus?: MemberAccessStatus;
  planTier?: MemberPlanTier;
  identityStatus?: IdentityVerificationStatus;
  personaMode?: PersonaMode;
  actor: AdminActorContext;
}): Promise<void> {
  const path = `users/${params.targetUid}`;
  try {
    const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
    const changes: string[] = [];
    if (params.accessStatus !== undefined) {
      payload.accessStatus = params.accessStatus;
      if (params.accessStatus === "approved") {
        payload.approvedBy = clampStr(params.actor.displayName || params.actor.email, 120);
        payload.approvedAt = serverTimestamp();
      }
      changes.push(`quyền truy cập -> ${params.accessStatus}`);
    }
    if (params.planTier !== undefined) {
      payload.planTier = params.planTier;
      changes.push(`gói -> ${params.planTier}`);
    }
    if (params.identityStatus !== undefined) {
      payload.identityStatus = params.identityStatus;
      changes.push(`danh tính -> ${params.identityStatus}`);
    }
    if (params.personaMode !== undefined) {
      payload.personaMode = params.personaMode;
      changes.push(`vai trò -> ${params.personaMode}`);
    }
    await updateDoc(doc(db, "users", params.targetUid), payload);
    await logAdminAction({
      actor: params.actor,
      actionType:
        params.planTier !== undefined && params.accessStatus === undefined
          ? "plan_tier_change"
          : "access_review",
      targetType: "user",
      targetId: params.targetUid,
      summary: `Xét duyệt thành viên ${params.targetName}: ${changes.join(", ")}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export function subscribeFeatureEntitlements(
  onUpdate: (config: FeatureEntitlementConfig) => void,
): Unsubscribe {
  return onSnapshot(
    doc(db, "systemConfig", "featureEntitlements"),
    (snap) => {
      if (snap.exists()) {
        onUpdate(normalizeFeatureEntitlementConfig(snap.data()));
      } else {
        onUpdate(DEFAULT_FEATURE_ENTITLEMENTS);
      }
    },
    () => onUpdate(DEFAULT_FEATURE_ENTITLEMENTS),
  );
}

export async function saveFeatureEntitlementsConfig(
  config: FeatureEntitlementConfig,
  actor: AdminActorContext,
): Promise<FeatureEntitlementConfig> {
  const path = "systemConfig/featureEntitlements";
  const normalized: FeatureEntitlementConfig = {
    ...normalizeFeatureEntitlementConfig(config),
    version: (config.version || 1) + 1,
    updatedAt: new Date().toISOString(),
    updatedBy: clampStr(actor.email || actor.displayName, 200),
  };
  try {
    await setDoc(doc(db, "systemConfig", "featureEntitlements"), normalized);
    await logAdminAction({
      actor,
      actionType: "feature_config",
      targetType: "system",
      targetId: "featureEntitlements",
      summary: `Cập nhật cấu hình tính năng Miễn phí / Đóng phí (v${normalized.version})`,
    });
    return normalized;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}


