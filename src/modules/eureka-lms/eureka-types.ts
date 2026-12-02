/**
 * @tks/eureka-lms — Domain Types & Clean Architecture Contracts
 * Đồng bộ hoàn toàn với Kho Thư Viện Chuẩn Hóa Toán Khai Sáng & Sổ Liên Lạc.
 */

import type {
  AzotaAssignmentConfig,
  AzotaClassroom,
  AzotaClassroomStudent,
  AzotaDifficultyLevel,
  AzotaDocumentType,
  AzotaExamDocument,
  AzotaExamPurpose,
  AzotaGradeTaxonomy,
  AzotaLocalDatabasePayload,
  AzotaNormalizedQuestion,
  AzotaNormalizedQuestionFormat,
  AzotaQuestionOption,
  AzotaRawAnswerType,
  AzotaStudentSubmission,
  AzotaSubjectItem,
  AzotaTrueFalseScoreScale,
  AzotaTrueFalseStatement,
  AzotaWhenShowAnswerMode,
  AzotaWhenShowResultMode,
  AzotaWhoAllowMode,
} from "../azota-lms/azota-types";

export type {
  AzotaAssignmentConfig,
  AzotaClassroom,
  AzotaClassroomStudent,
  AzotaDifficultyLevel,
  AzotaDocumentType,
  AzotaExamDocument,
  AzotaExamPurpose,
  AzotaGradeTaxonomy,
  AzotaLocalDatabasePayload,
  AzotaNormalizedQuestion,
  AzotaNormalizedQuestionFormat,
  AzotaQuestionOption,
  AzotaRawAnswerType,
  AzotaStudentSubmission,
  AzotaSubjectItem,
  AzotaTrueFalseScoreScale,
  AzotaTrueFalseStatement,
  AzotaWhenShowAnswerMode,
  AzotaWhenShowResultMode,
  AzotaWhoAllowMode,
};

export type EurekaDocumentType = AzotaDocumentType;
export type EurekaDifficultyLevel = AzotaDifficultyLevel;
export type EurekaQuestionFormat = AzotaNormalizedQuestionFormat;
export type EurekaSubjectItem = AzotaSubjectItem;
export type EurekaGradeTaxonomy = AzotaGradeTaxonomy;
export type EurekaExamPurpose = AzotaExamPurpose;
export type EurekaQuestionOption = AzotaQuestionOption;
export type EurekaTrueFalseStatement = AzotaTrueFalseStatement;
export type EurekaNormalizedQuestion = AzotaNormalizedQuestion;
export type EurekaExamDocument = AzotaExamDocument;
export type EurekaClassroomStudent = AzotaClassroomStudent;
export type EurekaClassroom = AzotaClassroom;
export type EurekaAssignmentConfig = AzotaAssignmentConfig;
export type EurekaStudentSubmission = AzotaStudentSubmission;
export type EurekaTrueFalseScoreScale = AzotaTrueFalseScoreScale;
export type EurekaLocalDatabasePayload = AzotaLocalDatabasePayload;

export type EurekaMainNavTab =
  | "dashboard_welcome"
  | "classroom_manager"
  | "exam_library"
  | "teacher_private_exams"
  | "assignment_config"
  | "student_exam_portal"
  | "gradebook_omr";

export interface EurekaUserIdentity {
  uid: string;
  displayName: string;
  email?: string | null;
  role?: "teacher" | "student" | "admin";
}

export interface EurekaTeacherClassroomLMSProps {
  currentUser?: EurekaUserIdentity;
  onSyncExamToGlobalArena?: (exam: EurekaExamDocument) => void;
  onOpenStandardLibrary?: () => void;
}
