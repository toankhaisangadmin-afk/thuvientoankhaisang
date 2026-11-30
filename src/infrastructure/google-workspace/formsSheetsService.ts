/**
 * @tks/infrastructure-workspace — Google Forms, Sheets & Slides Service
 */

import { requireWorkspaceToken } from "./shared";

export interface GoogleFormQuestionSeed {
  prompt: string;
  options: string[];
  correctIndex?: number;
}

export async function exportRowsToGoogleSheets(
  params: {
    spreadsheetTitle: string;
    sheetTitle: string;
    headers: string[];
    rows: Array<Array<string | number>>;
  },
  accessToken?: string | null,
): Promise<{ spreadsheetId: string; spreadsheetUrl: string }> {
  const token = requireWorkspaceToken(accessToken);

  const createRes = await fetch("https://sheets.googleapis.com/v4/spreadsheets", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      properties: { title: params.spreadsheetTitle },
      sheets: [{ properties: { title: params.sheetTitle || "BangDiem" } }],
    }),
  });

  const created = (await createRes.json()) as {
    spreadsheetId?: string;
    spreadsheetUrl?: string;
    sheets?: Array<{ properties?: { title?: string } }>;
    error?: { message?: string };
  };
  if (!createRes.ok || !created.spreadsheetId) {
    throw new Error(
      created.error?.message || "Không thể khởi tạo bảng tính Google Sheets.",
    );
  }

  const actualSheetName = created.sheets?.[0]?.properties?.title || params.sheetTitle || "BangDiem";
  const range = encodeURIComponent(`'${actualSheetName}'!A1`);
  const values = [params.headers, ...params.rows];

  const writeRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${created.spreadsheetId}/values/${range}?valueInputOption=USER_ENTERED`,
    {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ values }),
    },
  );

  if (!writeRes.ok) {
    const errJson = (await writeRes.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new Error(errJson.error?.message || "Đã tạo Sheet nhưng chưa ghi được dòng dữ liệu.");
  }

  return {
    spreadsheetId: created.spreadsheetId,
    spreadsheetUrl:
      created.spreadsheetUrl ||
      `https://docs.google.com/spreadsheets/d/${created.spreadsheetId}`,
  };
}

export async function createGoogleSlidesLesson(
  params: {
    title: string;
    slides: Array<{ heading: string; bullets: string[] }>;
  },
  accessToken?: string | null,
): Promise<{ presentationId: string; presentationUrl: string }> {
  const token = requireWorkspaceToken(accessToken);
  const createRes = await fetch("https://slides.googleapis.com/v1/presentations", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ title: params.title }),
  });
  const created = (await createRes.json()) as {
    presentationId?: string;
    slides?: Array<{
      objectId: string;
      pageElements?: Array<{
        objectId: string;
        shape?: { placeholder?: { type?: string } };
      }>;
    }>;
    error?: { message?: string };
  };
  if (!createRes.ok || !created.presentationId) {
    throw new Error(created.error?.message || "Không thể khởi tạo bài giảng Google Slides.");
  }

  const safePresId = encodeURIComponent(created.presentationId.trim());
  const requests: Array<Record<string, unknown>> = [];

  const firstSlide = created.slides?.[0];
  if (firstSlide?.pageElements) {
    const titleBox = firstSlide.pageElements.find(
      (el) => el.shape?.placeholder?.type === "CENTERED_TITLE" || el.shape?.placeholder?.type === "TITLE",
    );
    const subtitleBox = firstSlide.pageElements.find(
      (el) => el.shape?.placeholder?.type === "SUBTITLE",
    );
    if (titleBox) {
      requests.push({
        insertText: { objectId: titleBox.objectId, insertionIndex: 0, text: params.title },
      });
    }
    if (subtitleBox) {
      requests.push({
        insertText: {
          objectId: subtitleBox.objectId,
          insertionIndex: 0,
          text: "Hệ sinh thái Học tập Toán Khai Sáng",
        },
      });
    }
  }

  params.slides.forEach((sl, idx) => {
    const slideId = `tks_slide_${idx}_${Date.now()}`;
    const titleId = `tks_title_${idx}_${Date.now()}`;
    const bodyId = `tks_body_${idx}_${Date.now()}`;
    requests.push({
      createSlide: {
        objectId: slideId,
        slideLayoutReference: { predefinedLayout: "TITLE_AND_BODY" },
        placeholderIdMappings: [
          { layoutPlaceholder: { type: "TITLE", index: 0 }, objectId: titleId },
          { layoutPlaceholder: { type: "BODY", index: 0 }, objectId: bodyId },
        ],
      },
    });
    requests.push({
      insertText: { objectId: titleId, insertionIndex: 0, text: sl.heading },
    });
    requests.push({
      insertText: {
        objectId: bodyId,
        insertionIndex: 0,
        text: sl.bullets.map((b) => `• ${b}`).join("\n"),
      },
    });
  });

  if (requests.length > 0) {
    const batchRes = await fetch(
      `https://slides.googleapis.com/v1/presentations/${safePresId}:batchUpdate`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ requests }),
      },
    );
    if (!batchRes.ok) {
      const errJson = (await batchRes.json().catch(() => ({}))) as { error?: { message?: string } };
      throw new Error(
        errJson.error?.message || "Đã tạo file Slides nhưng chưa cập nhật được nội dung slide.",
      );
    }
  }

  return {
    presentationId: created.presentationId,
    presentationUrl: `https://docs.google.com/presentation/d/${safePresId}/edit`,
  };
}

export async function createGoogleFormQuiz(
  params: {
    title: string;
    description?: string;
    isQuiz?: boolean;
    questions: GoogleFormQuestionSeed[];
  },
  accessToken?: string | null,
): Promise<{ formId: string; responderUri: string; editUrl: string }> {
  const token = requireWorkspaceToken(accessToken);
  const createRes = await fetch("https://forms.googleapis.com/v1/forms", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      info: {
        title: params.title,
        documentTitle: params.title,
      },
    }),
  });
  const created = (await createRes.json()) as {
    formId?: string;
    responderUri?: string;
    error?: { message?: string };
  };
  if (!createRes.ok || !created.formId) {
    throw new Error(created.error?.message || "Không thể khởi tạo biểu mẫu Google Forms.");
  }

  const safeFormId = encodeURIComponent(created.formId.trim());
  const requests: Array<Record<string, unknown>> = [];

  if (params.description) {
    requests.push({
      updateFormInfo: {
        info: { description: params.description },
        updateMask: "description",
      },
    });
  }

  if (params.isQuiz !== false) {
    requests.push({
      updateSettings: {
        settings: { quizSettings: { isQuiz: true } },
        updateMask: "quizSettings.isQuiz",
      },
    });
  }

  params.questions.forEach((q, idx) => {
    const cleanOptions = q.options.filter((o) => o.trim().length > 0);
    const questionSpec: Record<string, unknown> = {
      required: true,
      choiceQuestion: {
        type: "RADIO",
        options: (cleanOptions.length >= 2 ? cleanOptions : ["Đáp án A", "Đáp án B"]).map(
          (value) => ({ value }),
        ),
        shuffle: false,
      },
    };
    if (
      params.isQuiz !== false &&
      typeof q.correctIndex === "number" &&
      cleanOptions[q.correctIndex]
    ) {
      questionSpec.grading = {
        pointValue: 1,
        correctAnswers: {
          answers: [{ value: cleanOptions[q.correctIndex] }],
        },
      };
    }

    requests.push({
      createItem: {
        item: {
          title: q.prompt,
          questionItem: {
            question: questionSpec,
          },
        },
        location: { index: idx },
      },
    });
  });

  if (requests.length > 0) {
    const batchRes = await fetch(
      `https://forms.googleapis.com/v1/forms/${safeFormId}:batchUpdate`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ requests }),
      },
    );
    if (!batchRes.ok) {
      const errJson = (await batchRes.json().catch(() => ({}))) as { error?: { message?: string } };
      throw new Error(
        errJson.error?.message || "Đã tạo Google Form nhưng chưa thêm được danh sách câu hỏi.",
      );
    }
  }

  return {
    formId: created.formId,
    responderUri:
      created.responderUri || `https://docs.google.com/forms/d/${safeFormId}/viewform`,
    editUrl: `https://docs.google.com/forms/d/${safeFormId}/edit`,
  };
}

export async function listGoogleFormResponses(
  formId: string,
  accessToken?: string | null,
): Promise<{
  formId: string;
  title: string;
  totalResponses: number;
  recentResponses: Array<{
    responseId: string;
    lastSubmittedTime: string;
    totalScore?: number;
  }>;
}> {
  const token = requireWorkspaceToken(accessToken);
  const safeFormId = encodeURIComponent(formId.trim());
  if (!safeFormId) {
    throw new Error("Vui lòng nhập Form ID hợp lệ.");
  }

  const [formRes, respRes] = await Promise.all([
    fetch(`https://forms.googleapis.com/v1/forms/${safeFormId}`, {
      headers: { Authorization: `Bearer ${token}` },
    }),
    fetch(`https://forms.googleapis.com/v1/forms/${safeFormId}/responses?pageSize=20`, {
      headers: { Authorization: `Bearer ${token}` },
    }),
  ]);

  const formJson = (await formRes.json()) as {
    info?: { title?: string };
    error?: { message?: string };
  };
  if (!formRes.ok) {
    throw new Error(formJson.error?.message || "Không tìm thấy Google Form với ID này.");
  }

  const respJson = (await respRes.json()) as {
    responses?: Array<{
      responseId?: string;
      lastSubmittedTime?: string;
      totalScore?: number;
    }>;
    error?: { message?: string };
  };
  if (!respRes.ok) {
    throw new Error(respJson.error?.message || "Không thể đọc phản hồi từ Google Forms.");
  }

  const list = Array.isArray(respJson.responses) ? respJson.responses : [];
  return {
    formId: formId.trim(),
    title: formJson.info?.title || "Biểu mẫu Google Forms",
    totalResponses: list.length,
    recentResponses: list.slice(0, 10).map((r) => ({
      responseId: r.responseId || "",
      lastSubmittedTime: r.lastSubmittedTime || "",
      totalScore: typeof r.totalScore === "number" ? r.totalScore : undefined,
    })),
  };
}
