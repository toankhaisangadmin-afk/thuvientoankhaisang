/**
 * Google Workspace API Client (Calendar, Meet, Drive, Sheets)
 * Uses client-side Firebase OAuth access tokens stored strictly in RAM.
 */

import { getWorkspaceAccessToken } from "../lib/firebase";

function requireToken(explicitToken?: string | null): string {
  const token = explicitToken || getWorkspaceAccessToken();
  if (!token) {
    throw new Error(
      "Chưa kết nối quyền Google Workspace trong phiên này. Vui lòng nhấn 'Kết nối Google Workspace'.",
    );
  }
  return token;
}

export async function createGoogleMeetSpace(
  accessToken?: string | null,
): Promise<{ meetingUri: string; meetingCode: string; spaceName: string }> {
  const token = requireToken(accessToken);
  const res = await fetch("https://meet.googleapis.com/v2/spaces", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({}),
  });
  const data = (await res.json()) as {
    name?: string;
    meetingUri?: string;
    meetingCode?: string;
    error?: { message?: string };
  };
  if (!res.ok || !data.meetingUri) {
    throw new Error(
      data.error?.message || "Không thể khởi tạo phòng Google Meet. Kiểm tra lại quyền Meet API.",
    );
  }
  return {
    spaceName: data.name || "",
    meetingUri: data.meetingUri,
    meetingCode: data.meetingCode || "",
  };
}

export async function createGoogleCalendarSessionEvent(
  params: {
    summary: string;
    description: string;
    startIso: string;
    endIso: string;
    meetingUrl?: string;
    createAutoMeet?: boolean;
    attendeeEmails?: string[];
  },
  accessToken?: string | null,
): Promise<{ eventId: string; htmlLink: string; hangoutLink?: string }> {
  const token = requireToken(accessToken);
  const query = params.createAutoMeet ? "?conferenceDataVersion=1" : "";
  const body: Record<string, unknown> = {
    summary: params.summary,
    description: params.meetingUrl
      ? `${params.description}\n\nLiên kết tham gia: ${params.meetingUrl}`
      : params.description,
    location: params.meetingUrl || "Lớp học trực tuyến Toán Khai Sáng",
    start: {
      dateTime: params.startIso,
      timeZone: "Asia/Ho_Chi_Minh",
    },
    end: {
      dateTime: params.endIso,
      timeZone: "Asia/Ho_Chi_Minh",
    },
  };

  if (Array.isArray(params.attendeeEmails) && params.attendeeEmails.length > 0) {
    body.attendees = params.attendeeEmails
      .filter((e) => e.includes("@"))
      .map((email) => ({ email }));
  }

  if (params.createAutoMeet) {
    body.conferenceData = {
      createRequest: {
        requestId: `tks-meet-${Date.now()}`,
        conferenceSolutionKey: { type: "hangoutsMeet" },
      },
    };
  }

  const res = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events${query}`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    },
  );
  const data = (await res.json()) as {
    id?: string;
    htmlLink?: string;
    hangoutLink?: string;
    error?: { message?: string };
  };
  if (!res.ok || !data.id) {
    throw new Error(
      data.error?.message || "Không thể tạo sự kiện trên Google Calendar.",
    );
  }
  return {
    eventId: data.id,
    htmlLink: data.htmlLink || "",
    hangoutLink: data.hangoutLink,
  };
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
  const token = requireToken(accessToken);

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

export async function saveFileToGoogleDrive(
  params: {
    filename: string;
    mimeType: string;
    content: string;
  },
  accessToken?: string | null,
): Promise<{ fileId: string; webViewLink: string }> {
  const token = requireToken(accessToken);
  const boundary = `tks_drive_boundary_${Date.now()}`;
  const metadata = JSON.stringify({
    name: params.filename,
    mimeType: params.mimeType,
  });

  const multipartBody =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${metadata}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${params.mimeType}; charset=UTF-8\r\n\r\n` +
    `${params.content}\r\n` +
    `--${boundary}--`;

  const res = await fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
    },
  );

  const data = (await res.json()) as {
    id?: string;
    webViewLink?: string;
    error?: { message?: string };
  };
  if (!res.ok || !data.id) {
    throw new Error(data.error?.message || "Không thể lưu tệp lên Google Drive.");
  }

  return {
    fileId: data.id,
    webViewLink: data.webViewLink || `https://drive.google.com/file/d/${data.id}/view`,
  };
}

// =========================================================================
// GOOGLE DRIVE FILE BROWSER (READ-ONLY)
// =========================================================================

export interface WorkspaceDriveFile {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  webViewLink?: string;
}

export async function listRecentWorkspaceFiles(
  accessToken?: string | null,
  mimeTypeFilter?: string,
): Promise<WorkspaceDriveFile[]> {
  const token = requireToken(accessToken);
  const qParts = ["trashed=false"];
  if (mimeTypeFilter) {
    qParts.push(`mimeType='${mimeTypeFilter.replace(/'/g, "\\'")}'`);
  }
  const queryStr = encodeURIComponent(qParts.join(" and "));
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files?pageSize=20&orderBy=modifiedTime%20desc&fields=files(id,name,mimeType,modifiedTime,webViewLink)&q=${queryStr}`,
    {
      headers: { Authorization: `Bearer ${token}` },
    },
  );
  const data = (await res.json()) as {
    files?: WorkspaceDriveFile[];
    error?: { message?: string };
  };
  if (!res.ok) {
    throw new Error(data.error?.message || "Không thể tải danh sách tệp từ Google Drive.");
  }
  return Array.isArray(data.files) ? data.files : [];
}

export async function ensureDriveFolder(
  folderName: string,
  parentId?: string,
  accessToken?: string | null,
): Promise<{ folderId: string; webViewLink: string }> {
  const token = requireToken(accessToken);
  const cleanName = folderName.trim().slice(0, 120) || "Toán Khai Sáng";
  const escaped = cleanName.replace(/'/g, "\\'");
  const qParts = [
    "trashed=false",
    "mimeType='application/vnd.google-apps.folder'",
    `name='${escaped}'`,
  ];
  if (parentId) {
    qParts.push(`'${parentId.replace(/'/g, "\\'")}' in parents`);
  }
  const searchUrl = `https://www.googleapis.com/drive/v3/files?pageSize=5&fields=files(id,name,webViewLink)&q=${encodeURIComponent(
    qParts.join(" and "),
  )}`;
  const searchRes = await fetch(searchUrl, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (searchRes.ok) {
    const found = (await searchRes.json()) as {
      files?: Array<{ id: string; webViewLink?: string }>;
    };
    const existing = found.files?.[0];
    if (existing?.id) {
      return {
        folderId: existing.id,
        webViewLink: existing.webViewLink || `https://drive.google.com/drive/folders/${existing.id}`,
      };
    }
  }

  const body: Record<string, unknown> = {
    name: cleanName,
    mimeType: "application/vnd.google-apps.folder",
  };
  if (parentId) {
    body.parents = [parentId];
  }
  const createRes = await fetch(
    "https://www.googleapis.com/drive/v3/files?fields=id,webViewLink",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    },
  );
  const created = (await createRes.json()) as {
    id?: string;
    webViewLink?: string;
    error?: { message?: string };
  };
  if (!createRes.ok || !created.id) {
    throw new Error(created.error?.message || "Không thể tạo thư mục trên Google Drive.");
  }
  return {
    folderId: created.id,
    webViewLink: created.webViewLink || `https://drive.google.com/drive/folders/${created.id}`,
  };
}

export async function moveDriveFileToFolder(
  fileId: string,
  folderId: string,
  accessToken?: string | null,
): Promise<void> {
  const token = requireToken(accessToken);
  const safeFileId = encodeURIComponent(fileId.trim());
  const metaRes = await fetch(
    `https://www.googleapis.com/drive/v3/files/${safeFileId}?fields=parents`,
    {
      headers: { Authorization: `Bearer ${token}` },
    },
  );
  let removeParents = "";
  if (metaRes.ok) {
    const meta = (await metaRes.json()) as { parents?: string[] };
    if (Array.isArray(meta.parents) && meta.parents.length > 0) {
      removeParents = `&removeParents=${encodeURIComponent(meta.parents.join(","))}`;
    }
  }
  await fetch(
    `https://www.googleapis.com/drive/v3/files/${safeFileId}?addParents=${encodeURIComponent(
      folderId.trim(),
    )}${removeParents}&fields=id,parents`,
    {
      method: "PATCH",
      headers: { Authorization: `Bearer ${token}` },
    },
  );
}

// =========================================================================
// GOOGLE DOCS API (docs.googleapis.com/v1)
// =========================================================================

export async function createGoogleDocReport(
  params: {
    title: string;
    sections: Array<{ heading: string; body: string }>;
  },
  accessToken?: string | null,
): Promise<{ documentId: string; documentUrl: string }> {
  const token = requireToken(accessToken);
  const createRes = await fetch("https://docs.googleapis.com/v1/documents", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ title: params.title }),
  });
  const created = (await createRes.json()) as {
    documentId?: string;
    error?: { message?: string };
  };
  if (!createRes.ok || !created.documentId) {
    throw new Error(created.error?.message || "Không thể khởi tạo tài liệu Google Docs.");
  }

  const textBlocks = params.sections
    .map((sec) => `${sec.heading}\n${sec.body}\n\n`)
    .join("");

  if (textBlocks.trim()) {
    const safeDocId = encodeURIComponent(created.documentId.trim());
    const batchRes = await fetch(
      `https://docs.googleapis.com/v1/documents/${safeDocId}:batchUpdate`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          requests: [
            {
              insertText: {
                location: { index: 1 },
                text: `${params.title}\n\n${textBlocks}`,
              },
            },
          ],
        }),
      },
    );
    if (!batchRes.ok) {
      const errJson = (await batchRes.json().catch(() => ({}))) as { error?: { message?: string } };
      throw new Error(
        errJson.error?.message || "Đã tạo Google Doc nhưng chưa ghi được nội dung.",
      );
    }
  }

  return {
    documentId: created.documentId,
    documentUrl: `https://docs.google.com/document/d/${encodeURIComponent(created.documentId)}/edit`,
  };
}

export async function readGoogleDocSummary(
  documentId: string,
  accessToken?: string | null,
): Promise<{ documentId: string; title: string; previewText: string }> {
  const token = requireToken(accessToken);
  const safeDocId = encodeURIComponent(documentId.trim());
  if (!safeDocId) {
    throw new Error("Vui lòng nhập Document ID hợp lệ.");
  }
  const res = await fetch(`https://docs.googleapis.com/v1/documents/${safeDocId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = (await res.json()) as {
    documentId?: string;
    title?: string;
    body?: {
      content?: Array<{
        paragraph?: {
          elements?: Array<{ textRun?: { content?: string } }>;
        };
      }>;
    };
    error?: { message?: string };
  };
  if (!res.ok || !data.documentId) {
    throw new Error(data.error?.message || "Không thể đọc tài liệu Google Docs.");
  }
  const previewText = (data.body?.content || [])
    .flatMap((block) => block.paragraph?.elements || [])
    .map((el) => el.textRun?.content || "")
    .join("")
    .trim()
    .slice(0, 600);

  return {
    documentId: data.documentId,
    title: data.title || "Tài liệu Google Docs",
    previewText,
  };
}

export interface ParsedExamQuestionDraft {
  format: "mcq" | "true_false" | "short_answer";
  content: string;
  options: Array<{ id: "A" | "B" | "C" | "D"; text: string }>;
  correctOptionId: "A" | "B" | "C" | "D";
  statements: Array<{ id: "a" | "b" | "c" | "d"; text: string; isTrue: boolean }>;
  shortAnswerValue: string;
  explanation: string;
}

export async function readGoogleDocFull(
  documentId: string,
  accessToken?: string | null,
): Promise<{ documentId: string; title: string; fullText: string }> {
  const token = requireToken(accessToken);
  const safeDocId = encodeURIComponent(documentId.trim());
  if (!safeDocId) {
    throw new Error("Vui lòng nhập Document ID hợp lệ.");
  }
  const res = await fetch(`https://docs.googleapis.com/v1/documents/${safeDocId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = (await res.json()) as {
    documentId?: string;
    title?: string;
    body?: {
      content?: Array<{
        paragraph?: {
          elements?: Array<{ textRun?: { content?: string } }>;
        };
        table?: {
          tableRows?: Array<{
            tableCells?: Array<{
              content?: Array<{
                paragraph?: {
                  elements?: Array<{ textRun?: { content?: string } }>;
                };
              }>;
            }>;
          }>;
        };
      }>;
    };
    error?: { message?: string };
  };
  if (!res.ok || !data.documentId) {
    throw new Error(data.error?.message || "Không thể đọc toàn bộ nội dung Google Docs.");
  }

  const lines: string[] = [];
  for (const block of data.body?.content || []) {
    if (block.paragraph?.elements) {
      const txt = block.paragraph.elements.map((el) => el.textRun?.content || "").join("");
      if (txt.trim()) lines.push(txt.replace(/\r/g, ""));
    }
    if (block.table?.tableRows) {
      for (const row of block.table.tableRows) {
        const cellTexts = (row.tableCells || [])
          .map((cell) =>
            (cell.content || [])
              .flatMap((c) => c.paragraph?.elements || [])
              .map((el) => el.textRun?.content || "")
              .join("")
              .trim(),
          )
          .filter(Boolean);
        if (cellTexts.length > 0) lines.push(cellTexts.join(" | "));
      }
    }
  }

  return {
    documentId: data.documentId,
    title: data.title || "Tài liệu Google Docs",
    fullText: lines.join("\n").trim(),
  };
}

export function parseExamQuestionsFromText(rawText: string): ParsedExamQuestionDraft[] {
  const normalized = rawText.replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];

  // Split blocks starting with Câu 1., Câu 1:, Bài 1., etc.
  const chunks = normalized
    .split(/(?=(?:^|\n)\s*(?:Câu|Bài)\s+\d+\s*[:.)])/gi)
    .map((c) => c.trim())
    .filter((c) => /^(?:Câu|Bài)\s+\d+/i.test(c) || c.length > 20);

  const results: ParsedExamQuestionDraft[] = [];

  for (const chunk of chunks) {
    const withoutHeader = chunk.replace(/^(?:Câu|Bài)\s+\d+\s*[:.)]\s*/i, "").trim();
    if (!withoutHeader) continue;

    // Extract explanation / answer notes at bottom
    let mainBody = withoutHeader;
    let explanation = "";
    const solMatch = withoutHeader.match(/(?:^|\n)\s*(?:Lời giải|Hướng dẫn|Giải thích)\s*[:.]?\s*([\s\S]*)$/i);
    if (solMatch && solMatch.index !== undefined) {
      mainBody = withoutHeader.slice(0, solMatch.index).trim();
      explanation = solMatch[1].trim();
    }

    let answerLine = "";
    const ansMatch = mainBody.match(/(?:^|\n)\s*(?:Đáp án|Đáp số|Chọn)\s*[:.]?\s*([^\n]+)\s*$/i);
    if (ansMatch && ansMatch.index !== undefined) {
      answerLine = ansMatch[1].trim();
      mainBody = mainBody.slice(0, ansMatch.index).trim();
    }

    // Check if True/False statements a) b) c) d)
    const tfMatches = [...mainBody.matchAll(/(?:^|\n|\s)([abcd])\)\s+([\s\S]*?)(?=(?:\n|\s)[abcd]\)\s+|$)/g)];
    if (tfMatches.length >= 2) {
      const firstIdx = mainBody.search(/(?:^|\n|\s)a\)\s+/);
      const stem = firstIdx > 0 ? mainBody.slice(0, firstIdx).trim() : mainBody;
      const stmtMap = new Map<"a" | "b" | "c" | "d", { text: string; isTrue: boolean }>();
      for (const m of tfMatches) {
        const id = m[1] as "a" | "b" | "c" | "d";
        let stText = m[2].trim();
        let isTrue = true;
        if (/\((?:Sai|S)\)\s*$/i.test(stText)) {
          isTrue = false;
          stText = stText.replace(/\((?:Sai|S)\)\s*$/i, "").trim();
        } else if (/\((?:Đúng|Đ)\)\s*$/i.test(stText)) {
          isTrue = true;
          stText = stText.replace(/\((?:Đúng|Đ)\)\s*$/i, "").trim();
        } else if (answerLine) {
          const hint = answerLine.match(new RegExp(`${id}\\s*[-:.]?\\s*(Đ|Đúng|S|Sai|T|F)`, "i"));
          if (hint) {
            isTrue = /^(Đ|Đúng|T)$/i.test(hint[1]);
          }
        }
        stmtMap.set(id, { text: stText, isTrue });
      }
      results.push({
        format: "true_false",
        content: stem,
        options: [
          { id: "A", text: "" },
          { id: "B", text: "" },
          { id: "C", text: "" },
          { id: "D", text: "" },
        ],
        correctOptionId: "A",
        statements: (["a", "b", "c", "d"] as const).map((id) => ({
          id,
          text: stmtMap.get(id)?.text || `Mệnh đề ${id}`,
          isTrue: stmtMap.get(id)?.isTrue ?? true,
        })),
        shortAnswerValue: "",
        explanation,
      });
      continue;
    }

    // Check if MCQ A. B. C. D.
    const mcqMatches = [...mainBody.matchAll(/(?:^|\n|\s)([ABCD])[.)]\s+([\s\S]*?)(?=(?:\n|\s)[ABCD][.)]\s+|$)/g)];
    if (mcqMatches.length >= 2) {
      const firstOptIdx = mainBody.search(/(?:^|\n|\s)A[.)]\s+/);
      const stem = firstOptIdx > 0 ? mainBody.slice(0, firstOptIdx).trim() : mainBody;
      const optMap = new Map<"A" | "B" | "C" | "D", string>();
      for (const m of mcqMatches) {
        const id = m[1] as "A" | "B" | "C" | "D";
        optMap.set(id, m[2].trim());
      }
      const detectedCorrect = (answerLine.match(/\b([ABCD])\b/i)?.[1]?.toUpperCase() || "A") as
        | "A"
        | "B"
        | "C"
        | "D";
      results.push({
        format: "mcq",
        content: stem,
        options: (["A", "B", "C", "D"] as const).map((id) => ({
          id,
          text: optMap.get(id) || `Phương án ${id}`,
        })),
        correctOptionId: detectedCorrect,
        statements: [
          { id: "a", text: "", isTrue: true },
          { id: "b", text: "", isTrue: false },
          { id: "c", text: "", isTrue: true },
          { id: "d", text: "", isTrue: false },
        ],
        shortAnswerValue: "",
        explanation,
      });
      continue;
    }

    // Fallback: short_answer (Phần III)
    results.push({
      format: "short_answer",
      content: mainBody,
      options: [
        { id: "A", text: "" },
        { id: "B", text: "" },
        { id: "C", text: "" },
        { id: "D", text: "" },
      ],
      correctOptionId: "A",
      statements: [
        { id: "a", text: "", isTrue: true },
        { id: "b", text: "", isTrue: false },
        { id: "c", text: "", isTrue: true },
        { id: "d", text: "", isTrue: false },
      ],
      shortAnswerValue: answerLine || "0",
      explanation,
    });
  }

  return results;
}

// =========================================================================
// GOOGLE SLIDES API (slides.googleapis.com/v1)
// =========================================================================

export async function createGoogleSlidesLesson(
  params: {
    title: string;
    slides: Array<{ heading: string; bullets: string[] }>;
  },
  accessToken?: string | null,
): Promise<{ presentationId: string; presentationUrl: string }> {
  const token = requireToken(accessToken);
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

  // Populate initial title slide if present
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

// =========================================================================
// GOOGLE FORMS API (forms.googleapis.com/v1)
// =========================================================================

export interface GoogleFormQuestionSeed {
  prompt: string;
  options: string[];
  correctIndex?: number;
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
  const token = requireToken(accessToken);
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
  const token = requireToken(accessToken);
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

// =========================================================================
// GOOGLE CLASSROOM API (classroom.googleapis.com/v1)
// =========================================================================

export interface GoogleClassroomCourse {
  id: string;
  name: string;
  section?: string;
  descriptionHeading?: string;
  room?: string;
  ownerId?: string;
  courseState?: string;
  alternateLink?: string;
  enrollmentCode?: string;
}

export interface GoogleClassroomStudent {
  courseId: string;
  userId: string;
  fullName: string;
  emailAddress?: string;
  photoUrl?: string;
}

export async function listGoogleClassroomCourses(
  accessToken?: string | null,
): Promise<GoogleClassroomCourse[]> {
  const token = requireToken(accessToken);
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
  const token = requireToken(accessToken);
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
  const token = requireToken(accessToken);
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
  const token = requireToken(accessToken);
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
  const token = requireToken(accessToken);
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
  const token = requireToken(accessToken);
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

export interface GoogleClassroomCourseWorkItem {
  id: string;
  title: string;
  state?: string;
  maxPoints?: number;
  alternateLink?: string;
  associatedWithDeveloper?: boolean;
}

export async function listGoogleClassroomCourseWork(
  courseId: string,
  accessToken?: string | null,
): Promise<GoogleClassroomCourseWorkItem[]> {
  const token = requireToken(accessToken);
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

export interface GoogleClassroomSubmissionItem {
  id: string;
  courseWorkId: string;
  userId: string;
  state?: string;
  draftGrade?: number;
  assignedGrade?: number;
}

export async function listGoogleClassroomSubmissions(
  courseId: string,
  courseWorkId: string,
  accessToken?: string | null,
): Promise<GoogleClassroomSubmissionItem[]> {
  const token = requireToken(accessToken);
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
  const token = requireToken(accessToken);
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

// =========================================================================
// LOCAL SYNC METADATA MAP (Versioned Storage Key, Zero-PII-in-Public-DB)
// =========================================================================

const GC_SYNC_STORAGE_KEY = "toankhaisang:gc_sync_map:v1";

export interface GoogleClassroomSyncMap {
  classroomToCourse: Record<
    string,
    {
      courseId: string;
      courseName: string;
      driveFolderId?: string;
      driveFolderUrl?: string;
    }
  >;
  studentToGoogleUser: Record<
    string,
    {
      googleUserId: string;
      fullName: string;
      email?: string;
    }
  >;
  assignmentToCourseWork: Record<
    string,
    {
      courseId: string;
      courseWorkId: string;
      alternateLink?: string;
    }
  >;
}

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

