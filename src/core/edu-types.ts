/**
 * @tks/edu-core — Domain Types & Multi-Tenant K-12 Contracts
 * Pure TypeScript definitions (0 React/Browser/Cloud vendor lock-in).
 * Designed to run identically on Cloudflare Workers (Edge), Node Express, and Browser.
 */

export type OrgType = "national_hub" | "school" | "center" | "community";

export type VisibilityScope = "private_draft" | "tenant_only" | "school_shared" | "federated_global";

export type SchoolStage = "preschool" | "primary" | "middle" | "high";

export type GradingStandard = "preschool_milestone" | "tt27_competency" | "tt22_score10";

export type LiveSessionProvider = "google_meet" | "zoom" | "youtube_live";

export interface TenantProfile {
  id: string;
  slug: string;
  name: string;
  orgType: OrgType;
  regionCode?: string;
  embedDomainAllowlist: string[];
  activeStages: SchoolStage[];
  createdAt: string;
}

export interface GlobalLearnerProfile {
  globalLearnerId: string;
  studentCode: string;
  fullName: string;
  gender: "Nam" | "Nữ";
  dateOfBirth: string;
  currentStage: SchoolStage;
  tenantId: string;
  classroomId: string;
  classCodeHash: string;
  className: string;
  schoolName: string;
  schoolYear: string;
  homeroomTeacherName: string;
  attendanceRatePct: number;
  overallGpa10: number;
  conductTitle: string;
}

export interface LiveClassroomSession {
  id: string;
  tenantId: string;
  classroomId: string;
  classroomName: string;
  title: string;
  subjectName: string;
  teacherUid: string;
  teacherName: string;
  provider: LiveSessionProvider;
  meetingUrl: string;
  meetingCode?: string;
  hasPasscode?: boolean;
  calendarEventId?: string;
  isLivestream: boolean;
  scheduledStart: string;
  scheduledEnd: string;
  status: "scheduled" | "live" | "ended";
  attendeeCount: number;
  createdAt: string;
}

export interface R2MediaAssetRecord {
  id: string;
  tenantId: string;
  objectKey: string;
  publicUrl: string;
  sourceUrl?: string;
  contentType: string;
  sizeBytes: number;
  sha256: string;
  visibility: "public_cdn" | "private_signed";
  createdAt: string;
}

export interface AiCacheStats {
  totalEntries: number;
  totalHits: number;
  estimatedTokensSaved: number;
  lastUpdatedAt: string;
}

export interface CloudflareEdgeSnapshot {
  mode: "cloudflare_worker" | "edge_parity_local";
  d1TablesReady: number;
  tenantsCount: number;
  learnersCount: number;
  examsCount: number;
  questionsCount: number;
  mediaMirroredCount: number;
  mediaExternalPendingCount: number;
  liveSessionsCount: number;
  aiCache: AiCacheStats;
}

export interface QrInviteTokenPayload {
  token: string;
  tenantId: string;
  studentCode: string;
  classCodeHash: string;
  studentName: string;
  expiresAt: string;
  createdByUid: string;
}

export interface EmbedWidgetConfig {
  tenantId: string;
  module: "vnedu_parent" | "eureka_exam" | "azota_exam" | "live_classroom";
  targetOrigin: string;
  embedToken: string;
  expiresAt: string;
}
