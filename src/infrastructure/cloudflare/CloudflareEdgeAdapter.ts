/**
 * @tks/infrastructure-cloudflare — Clean Architecture Adapter implementing
 * IEdgeSyncGateway & IAiTutorGateway
 */

import { auth } from "../../lib/firebase";
import {
  createQrInviteToken,
  deleteLessonPlanEdge,
  fetchEdgeSnapshot,
  fetchLiveSessions,
  fetchMyLessonPlansEdge,
  fetchSharedResourceBySlugEdge,
  fetchWorkspaceSyncMapEdge,
  generateAiAdminReportEdge,
  generateAiLessonPlan5512Edge,
  generateSignedEmbedConfig,
  publishSharedResourceEdge,
  remixSharedResourceEdge,
  saveLessonPlanEdge,
  saveLiveClassroomSession,
  saveWorkspaceSyncMapEdge,
  syncOfflineExamSubmissionEdge,
} from "../../adapters/cloudflareEdgeClient";
import type {
  AdminReportDraft,
  GoogleClassroomSyncMap,
  IAiTutorGateway,
  IEdgeSyncGateway,
  ILessonPlanAndReportGateway,
  ISharePortalGateway,
  LessonPlan5512,
  SharedResourceRecord,
} from "../../domain/ports";
import {
  loadGoogleClassroomSyncMap,
  saveGoogleClassroomSyncMap,
} from "../google-workspace/classroomService";

export const cloudflareEdgeGateway: IEdgeSyncGateway = {
  getSnapshot: fetchEdgeSnapshot,
  fetchLiveSessions,
  saveLiveSession: saveLiveClassroomSession,
  async loadSyncMap(): Promise<GoogleClassroomSyncMap> {
    const local = loadGoogleClassroomSyncMap();
    const remote = await fetchWorkspaceSyncMapEdge();
    if (!remote) return local;
    const merged: GoogleClassroomSyncMap = {
      classroomToCourse: { ...local.classroomToCourse, ...remote.classroomToCourse },
      studentToGoogleUser: { ...local.studentToGoogleUser, ...remote.studentToGoogleUser },
      assignmentToCourseWork: {
        ...local.assignmentToCourseWork,
        ...remote.assignmentToCourseWork,
      },
    };
    saveGoogleClassroomSyncMap(merged);
    return merged;
  },
  async saveSyncMap(nextMap: GoogleClassroomSyncMap): Promise<void> {
    saveGoogleClassroomSyncMap(nextMap);
    await saveWorkspaceSyncMapEdge(nextMap);
  },
  createQrInvite: createQrInviteToken,
  generateEmbedConfig: generateSignedEmbedConfig,
  syncOfflineSubmission: syncOfflineExamSubmissionEdge,
};

export const geminiEdgeAiGateway: IAiTutorGateway = {
  async askSocraticHint(params) {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (params.onChunk) {
      headers["Accept"] = "text/event-stream";
    }
    if (auth.currentUser) {
      try {
        headers["Authorization"] = `Bearer ${await auth.currentUser.getIdToken()}`;
      } catch {
        // Proceed without token in local dev preview
      }
    }
    const response = await fetch("/api/ai-tutor", {
      method: "POST",
      headers,
      body: JSON.stringify({
        prompt: params.prompt,
        question: params.question,
        followUpMessage: params.followUpMessage,
        conversationHistory: params.conversationHistory,
        stream: Boolean(params.onChunk),
      }),
    });

    const contentType = response.headers.get("Content-Type") || "";
    if (response.ok && contentType.includes("text/event-stream") && response.body) {
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let accumulated = "";
      let finalReply = "";
      let finalModel: string | undefined;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split("\n\n");
        buffer = events.pop() || "";
        for (const evt of events) {
          const line = evt.trim();
          if (!line.startsWith("data:")) continue;
          const rawJson = line.slice(5).trim();
          if (!rawJson) continue;
          try {
            const parsed = JSON.parse(rawJson) as {
              delta?: string;
              done?: boolean;
              reply?: string;
              model?: string;
              error?: string;
            };
            if (parsed.error) throw new Error(parsed.error);
            if (parsed.model) finalModel = parsed.model;
            if (parsed.delta) {
              accumulated += parsed.delta;
              params.onChunk?.(accumulated);
            }
            if (parsed.done && parsed.reply) {
              finalReply = parsed.reply;
            }
          } catch (parseErr) {
            if (parseErr instanceof Error && parseErr.message && !rawJson.startsWith("{")) {
              // ignore malformed fragment
            } else if (parseErr instanceof Error && parseErr.message !== "Unexpected end of JSON input") {
              throw parseErr;
            }
          }
        }
      }
      const reply = (finalReply || accumulated).trim();
      if (!reply) {
        throw new Error("Không thể nhận phản hồi từ Gia sư AI Socratic.");
      }
      return { reply, cached: false, model: finalModel };
    }

    const payload = (await response.json()) as {
      reply?: string;
      cached?: boolean;
      model?: string;
      error?: string;
    };
    if (!response.ok || !payload.reply) {
      throw new Error(payload.error || "Không thể nhận phản hồi từ Gia sư AI Socratic.");
    }
    return {
      reply: payload.reply,
      cached: payload.cached,
      model: payload.model,
    };
  },
};

export const lessonPlanAndReportGateway: ILessonPlanAndReportGateway = {
  async generateLessonPlan5512(input): Promise<LessonPlan5512> {
    const raw = await generateAiLessonPlan5512Edge(input);
    const now = new Date().toISOString();
    return {
      id: `lp-${Date.now().toString(36)}`,
      authorUid: "",
      authorName: "",
      subjectName: input.subjectName,
      gradeLevel: input.gradeLevel,
      textbookSeries: input.textbookSeries,
      lessonTitle: input.lessonTitle,
      durationPeriods: input.durationPeriods,
      objectives: raw.objectives as LessonPlan5512["objectives"],
      equipment: String(raw.equipment || ""),
      activities: raw.activities as LessonPlan5512["activities"],
      homework: String(raw.homework || ""),
      quickQuizSeeds: Array.isArray(raw.quickQuizSeeds)
        ? (raw.quickQuizSeeds as LessonPlan5512["quickQuizSeeds"])
        : [],
      cached: Boolean(raw.cached),
      model: raw.model ? String(raw.model) : undefined,
      createdAt: now,
      updatedAt: now,
    };
  },
  async listMyLessonPlans(): Promise<LessonPlan5512[]> {
    const list = await fetchMyLessonPlansEdge();
    return list as unknown as LessonPlan5512[];
  },
  async saveLessonPlan(plan: LessonPlan5512): Promise<LessonPlan5512> {
    const saved = await saveLessonPlanEdge(plan as unknown as Record<string, unknown>);
    return saved as unknown as LessonPlan5512;
  },
  async deleteLessonPlan(id: string): Promise<void> {
    await deleteLessonPlanEdge(id);
  },
  async generateAdminReport(input): Promise<AdminReportDraft> {
    const raw = await generateAiAdminReportEdge(input as unknown as Record<string, unknown>);
    return raw as unknown as AdminReportDraft;
  },
};

export const sharePortalGateway: ISharePortalGateway = {
  async publishSharedResource(input): Promise<SharedResourceRecord> {
    const raw = await publishSharedResourceEdge(input as unknown as Record<string, unknown>);
    return raw as unknown as SharedResourceRecord;
  },
  async getSharedResourceBySlug(slug: string): Promise<SharedResourceRecord | null> {
    const raw = await fetchSharedResourceBySlugEdge(slug);
    return raw ? (raw as unknown as SharedResourceRecord) : null;
  },
  async remixSharedResource(slug: string): Promise<SharedResourceRecord> {
    const raw = await remixSharedResourceEdge(slug);
    return raw as unknown as SharedResourceRecord;
  },
};

