import "dotenv/config";
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GoogleGenAI, ThinkingLevel } from "@google/genai";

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
    correctOptionId?: string;
    shortAnswerValue?: string;
  };
  studentAnswer?: string;
  followUpMessage?: string;
  conversationHistory?: ChatTurn[];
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
    res.json({ ok: true, service: "toankhaisang-vinatest", timestamp: new Date().toISOString() });
  });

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
        contents.push({
          role: "user",
          parts: [{ text: basePrompt }],
        });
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
          parts: [
            {
              text: `Câu hỏi tiếp theo của học sinh: ${followUp}`,
            },
          ],
        });
      }

      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents,
        config: {
          systemInstruction,
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.LOW,
          },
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
