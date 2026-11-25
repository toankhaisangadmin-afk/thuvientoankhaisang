import "dotenv/config";
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === "production";

interface ChatTurn {
  role: "user" | "assistant";
  text: string;
}

interface AiTutorRequestBody {
  prompt?: string;
  question?: {
    id?: string;
    content?: string;
    grade?: string;
    chapter?: string;
    topic?: string;
    questionCategory?: string;
    difficulty?: string;
  };
  followUpMessage?: string;
  conversationHistory?: ChatTurn[];
}

interface AiRemixRequestBody {
  sourceQuestion: {
    subjectId: string;
    grade?: string;
    chapter?: string;
    topic?: string;
    questionCategory?: string;
    difficulty?: string;
    format?: "mcq" | "true_false" | "short_answer";
    content: string;
    options?: Array<{ id: string; text: string }>;
    correctOptionId?: string;
    statements?: Array<{ id: string; text: string; isTrue: boolean }>;
    shortAnswerValue?: string;
    explanation?: string;
  };
  remixMode: "parameter_variant" | "cross_topic_synthesis" | "format_transform";
  targetFormat?: "mcq" | "true_false" | "short_answer";
  targetDifficulty?: "nhan_biet" | "thong_hieu" | "van_dung" | "van_dung_cao";
  secondTopic?: string;
  teacherNote?: string;
}

interface AiGradeRequestBody {
  assignmentTitle: string;
  studentName: string;
  essayExplanation: string;
  autoScore10: number;
  questionsSummary: Array<{
    index: number;
    content: string;
    studentAnswer: string;
    canonicalAnswer: string;
    canonicalExplanation: string;
  }>;
}

interface ParentDispatchRequestBody {
  reportId: string;
  studentName: string;
  classroomName: string;
  avgScore10: number;
  teacherComment: string;
  strengths?: string;
  weaknesses?: string;
  parentEmail?: string;
  parentZalo?: string;
  parentMessenger?: string;
  reportUrl: string;
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured on the server.");
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "2mb" }));

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, service: "toankhaisang-platform", timestamp: new Date().toISOString() });
  });

  // 1. Gia sư AI Socratic RAG 3 Nấc
  app.post("/api/ai-tutor", async (req, res) => {
    try {
      const body = (req.body || {}) as AiTutorRequestBody;
      const basePrompt = (body.prompt || "").trim();
      const followUp = (body.followUpMessage || "").trim();

      if (!basePrompt && !followUp) {
        res.status(400).json({ error: "Thiếu nội dung câu hỏi hoặc prompt Gia sư AI." });
        return;
      }

      const ai = getGeminiClient();
      const systemInstruction = `Bạn là Gia sư Socratic chuyên sâu của nền tảng Toán Khai Sáng (toankhaisang.app).
Nguyên tắc sư phạm BẮT BUỘC:
1. Trả lời bằng tiếng Việt rõ ràng, thân thiện, chuẩn thuật ngữ SGK Việt Nam 2018 (2025–2026).
2. Khi được hỏi gợi ý lần đầu (chưa phải câu hỏi yêu cầu chốt đáp án cuối), hướng dẫn đúng 3 nấc Socratic:
   - Nấc 1 (Nhận diện giả thiết): Chỉ ra từ khóa, dữ kiện quan trọng nhất trong đề bài.
   - Nấc 2 (Câu hỏi gợi mở): Đặt 1–2 câu hỏi dẫn dắt ngắn giúp học sinh tự nhớ lại công thức/định lý của dạng toán.
   - Nấc 3 (Hướng biến đổi & Bẫy phòng thi): Nêu bước biến đổi mấu chốt và cảnh báo bẫy hay sai — KHÔNG tiết lộ thẳng chữ cái đáp án cuối (A/B/C/D) ở lượt gợi ý đầu tiên trừ khi học sinh hỏi tiếp để kiểm tra hoặc yêu cầu chốt đáp án.
3. Ở các lượt hỏi tiếp theo (follow-up), giải đáp trực tiếp vào vướng mắc học sinh vừa nêu, và nếu học sinh đã thử trả lời hoặc yêu cầu chốt thì xác nhận/chữa chi tiết bước tính.
4. Mọi biểu thức toán học PHẢI bọc trong LaTeX inline $...$ hoặc block $$...$$ chuẩn KaTeX (không dùng \\vec{{x}}, luôn dùng \\vec{x}).`;

      const contents: Array<{ role: "user" | "model"; parts: Array<{ text: string }> }> = [];
      if (basePrompt) {
        contents.push({ role: "user", parts: [{ text: basePrompt }] });
      }
      if (Array.isArray(body.conversationHistory)) {
        for (const turn of body.conversationHistory) {
          if (!turn?.text?.trim()) continue;
          contents.push({
            role: turn.role === "assistant" ? "model" : "user",
            parts: [{ text: turn.text.trim() }],
          });
        }
      }
      if (followUp) {
        contents.push({
          role: "user",
          parts: [{ text: `Câu hỏi tiếp theo của học sinh: ${followUp}` }],
        });
      }

      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });

      const replyText = (response.text || "").trim();
      if (!replyText) {
        res.status(502).json({ error: "Gia sư AI chưa trả về nội dung hợp lệ." });
        return;
      }

      res.json({ reply: replyText });
    } catch (error) {
      console.error("[/api/ai-tutor] Error:", error);
      const message = error instanceof Error ? error.message : "Lỗi máy chủ Gia sư AI.";
      res.status(500).json({ error: message });
    }
  });

  // 2. Xưởng Biên Soạn: Tái tạo / Biến đổi tham số / Phối trộn liên chủ đề câu hỏi
  app.post("/api/ai-remix-question", async (req, res) => {
    try {
      const body = (req.body || {}) as AiRemixRequestBody;
      if (!body.sourceQuestion?.content) {
        res.status(400).json({ error: "Thiếu nội dung câu hỏi gốc để tái tạo." });
        return;
      }

      const ai = getGeminiClient();
      const targetFormat = body.targetFormat || body.sourceQuestion.format || "mcq";
      const targetDifficulty = body.targetDifficulty || body.sourceQuestion.difficulty || "van_dung";

      const modeInstruction =
        body.remixMode === "cross_topic_synthesis"
          ? `PHỐI TRỘN LIÊN CHỦ ĐỀ: Kết hợp dạng toán gốc ("${body.sourceQuestion.questionCategory || body.sourceQuestion.topic || ""}") với chủ đề thứ hai: "${body.secondTopic || "Cực trị / Xác suất"}", tạo ra câu hỏi mới có tính tích hợp liên chuyên đề chuẩn cấu trúc Bộ GD&ĐT 2025-2026.`
          : body.remixMode === "format_transform"
            ? `CHUYỂN ĐỔI ĐỊNH DẠNG: Chuyển đổi bài toán gốc sang định dạng "${targetFormat}" (nếu là true_false phải có đủ 4 mệnh đề a, b, c, d có đúng và có sai; nếu là short_answer thì đáp số là số nguyên hoặc số thập phân gọn tối đa 4 ký tự).`
            : `TÁI TẠO BIẾN THỂ MỚI: Thay đổi số liệu, hàm số hoặc ngữ cảnh thực tế nhưng giữ nguyên bản chất phương pháp giải để chống học vẹt.`;

      const prompt = `Bạn là Chuyên gia Khảo thí Biên soạn Đề thi Toán Khai Sáng (chương trình GDPT 2018, cấu trúc 2025–2026).
Hãy tạo 1 câu hỏi MỚI hoàn toàn chính xác về mặt toán học/khoa học từ câu hỏi gốc dưới đây.

NHIỆM VỤ: ${modeInstruction}
Định dạng đầu ra yêu cầu: "${targetFormat}"
Mức độ Bloom mục tiêu: "${targetDifficulty}"
${body.teacherNote ? `Yêu cầu bổ sung của Giáo viên: ${body.teacherNote}` : ""}

CÂU HỎI GỐC:
- Môn: ${body.sourceQuestion.subjectId}
- Khối: ${body.sourceQuestion.grade || "GRADE_12"} | Chương: ${body.sourceQuestion.chapter || ""} | Bài: ${body.sourceQuestion.topic || ""}
- Nội dung: ${body.sourceQuestion.content}
- Lời giải gốc tham khảo: ${body.sourceQuestion.explanation || ""}

QUY TẮC BẮT BUỘC:
1. Tất cả công thức toán học viết bằng LaTeX inline $...$ chuẩn KaTeX (ví dụ $\\vec{u}$, $\\dfrac{a}{b}$).
2. Kiểm tra lại phép tính ít nhất 2 lần để đáp án đúng khớp 100% với lời giải 4 bước.
3. Nếu format="mcq": phải có đúng 4 options (id: "A","B","C","D") và correctOptionId thuộc A/B/C/D.
4. Nếu format="true_false": phải có đúng 4 statements (id: "a","b","c","d") với isTrue (boolean) và explanation ngắn gọn cho từng ý.
5. Nếu format="short_answer": phải có shortAnswerValue (chuỗi số ngắn gọn, ví dụ "12.5" hoặc "-4").`;

      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              content: { type: Type.STRING },
              questionCategory: { type: Type.STRING },
              crossTopics: { type: Type.ARRAY, items: { type: Type.STRING } },
              options: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    text: { type: Type.STRING },
                  },
                  required: ["id", "text"],
                },
              },
              correctOptionId: { type: Type.STRING },
              statements: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    text: { type: Type.STRING },
                    isTrue: { type: Type.BOOLEAN },
                    explanation: { type: Type.STRING },
                  },
                  required: ["id", "text", "isTrue"],
                },
              },
              shortAnswerValue: { type: Type.STRING },
              structuredExplanation: {
                type: Type.OBJECT,
                properties: {
                  givenInfo: { type: Type.STRING },
                  conceptHint: { type: Type.STRING },
                  stepByStep: { type: Type.STRING },
                  commonTrap: { type: Type.STRING },
                },
                required: ["givenInfo", "conceptHint", "stepByStep", "commonTrap"],
              },
            },
            required: ["content", "questionCategory", "crossTopics", "structuredExplanation"],
          },
        },
      });

      const parsed = JSON.parse(response.text || "{}");
      res.json({ remixedQuestion: parsed });
    } catch (error) {
      console.error("[/api/ai-remix-question] Error:", error);
      const message = error instanceof Error ? error.message : "Lỗi tái tạo câu hỏi bằng AI.";
      res.status(500).json({ error: message });
    }
  });

  // 3. Chấm điểm tự động bằng AI bám sát Kho Đáp án Chuẩn đã Thầy duyệt
  app.post("/api/ai-grade-submission", async (req, res) => {
    try {
      const body = (req.body || {}) as AiGradeRequestBody;
      if (!Array.isArray(body.questionsSummary) || body.questionsSummary.length === 0) {
        res.status(400).json({ error: "Thiếu dữ liệu bài làm để AI chấm điểm." });
        return;
      }

      const ai = getGeminiClient();
      const summaryText = body.questionsSummary
        .map(
          (item) =>
            `Câu ${item.index}: ${item.content}\n- Học sinh làm: ${item.studentAnswer || "Chưa trả lời"}\n- Đáp án chuẩn Thầy duyệt: ${item.canonicalAnswer}\n- Lời giải chuẩn: ${item.canonicalExplanation}`,
        )
        .join("\n\n");

      const prompt = `Bạn là Trợ lý Chấm bài Học thuật của thầy cô trên Toán Khai Sáng.
Hãy đánh giá bài làm "${body.assignmentTitle}" của học sinh ${body.studentName} dựa TUYỆT ĐỐI vào Kho Đáp án Chuẩn đã được giáo viên phê duyệt dưới đây.

Điểm trắc nghiệm máy đã chấm: ${body.autoScore10}/10.
Bài giải trình bày / giải thích tự luận thêm của học sinh:
"""
${body.essayExplanation || "(Học sinh không ghi thêm bài giải tự luận)"}
"""

CHI TIẾT TỪNG CÂU & ĐÁP ÁN CHUẨN THẦY DUYỆT:
${summaryText}

Hãy chấm điểm gợi ý (aiScore10 từ 0 đến 10 có tính thêm mức độ hợp lý của bài trình bày tự luận nếu có), chỉ ra rõ điểm mạnh, lỗi sai tư duy cần khắc phục và lời khuyên bước tiếp theo. Mọi công thức toán viết bằng LaTeX $...$.`;

      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              aiScore10: { type: Type.NUMBER },
              feedbackMarkdown: { type: Type.STRING },
            },
            required: ["aiScore10", "feedbackMarkdown"],
          },
        },
      });

      const parsed = JSON.parse(response.text || "{}");
      res.json(parsed);
    } catch (error) {
      console.error("[/api/ai-grade-submission] Error:", error);
      const message = error instanceof Error ? error.message : "Lỗi AI chấm bài.";
      res.status(500).json({ error: message });
    }
  });

  // 4. Cổng gửi báo cáo Phụ huynh (Email server-side nếu có key + tạo payload chuẩn Zalo/Messenger/Email)
  app.post("/api/parent-report/dispatch", async (req, res) => {
    try {
      const body = (req.body || {}) as ParentDispatchRequestBody;
      if (!body.reportId || !body.studentName) {
        res.status(400).json({ error: "Thiếu thông tin phiếu báo cáo học sinh." });
        return;
      }

      const subject = `[Toán Khai Sáng] Phiếu đánh giá học tập của em ${body.studentName} - ${body.classroomName}`;
      const messageText = `Kính gửi Phụ huynh em ${body.studentName} (${body.classroomName}),\n• Điểm trung bình hiện tại: ${body.avgScore10}/10\n${body.strengths ? `• Điểm mạnh: ${body.strengths}\n` : ""}${body.weaknesses ? `• Cần rèn thêm: ${body.weaknesses}\n` : ""}• Nhận xét của Thầy/Cô: ${body.teacherComment}\n• Xem phiếu chi tiết tại: ${body.reportUrl}`;

      let emailDispatched = false;
      const resendKey = process.env.RESEND_API_KEY;
      const resendFrom = process.env.RESEND_FROM_EMAIL;
      if (resendKey && resendFrom && body.parentEmail) {
        const resp = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${resendKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            from: resendFrom,
            to: [body.parentEmail],
            subject,
            text: messageText,
          }),
        });
        emailDispatched = resp.ok;
      }

      const mailtoUrl = `mailto:${encodeURIComponent(body.parentEmail || "")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(messageText)}`;

      res.json({
        emailDispatched,
        mailtoUrl,
        zaloMessage: messageText,
        messengerMessage: messageText,
      });
    } catch (error) {
      console.error("[/api/parent-report/dispatch] Error:", error);
      res.status(500).json({ error: "Không thể khởi tạo gói tin báo cáo phụ huynh." });
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== "true",
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Toán Khai Sáng server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
