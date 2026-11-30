/**
 * @tks/infrastructure-workspace — Google Drive & Google Docs + Exam Parser Service
 */

import { requireWorkspaceToken } from "./shared";

export interface WorkspaceDriveFile {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  webViewLink?: string;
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

export async function saveFileToGoogleDrive(
  params: {
    filename: string;
    mimeType: string;
    content: string;
  },
  accessToken?: string | null,
): Promise<{ fileId: string; webViewLink: string }> {
  const token = requireWorkspaceToken(accessToken);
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

export async function listRecentWorkspaceFiles(
  accessToken?: string | null,
  mimeTypeFilter?: string,
): Promise<WorkspaceDriveFile[]> {
  const token = requireWorkspaceToken(accessToken);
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
  const token = requireWorkspaceToken(accessToken);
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
  const token = requireWorkspaceToken(accessToken);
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

export async function createGoogleDocReport(
  params: {
    title: string;
    sections: Array<{ heading: string; body: string }>;
  },
  accessToken?: string | null,
): Promise<{ documentId: string; documentUrl: string }> {
  const token = requireWorkspaceToken(accessToken);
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
  const token = requireWorkspaceToken(accessToken);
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

export async function readGoogleDocFull(
  documentId: string,
  accessToken?: string | null,
): Promise<{ documentId: string; title: string; fullText: string }> {
  const token = requireWorkspaceToken(accessToken);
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

  const chunks = normalized
    .split(/(?=(?:^|\n)\s*(?:Câu|Bài)\s+\d+\s*[:.)])/gi)
    .map((c) => c.trim())
    .filter((c) => /^(?:Câu|Bài)\s+\d+/i.test(c) || c.length > 20);

  const results: ParsedExamQuestionDraft[] = [];

  for (const chunk of chunks) {
    const withoutHeader = chunk.replace(/^(?:Câu|Bài)\s+\d+\s*[:.)]\s*/i, "").trim();
    if (!withoutHeader) continue;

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
