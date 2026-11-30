/**
 * @tks/infrastructure-workspace — Google Meet & Google Calendar Service
 */

import { requireWorkspaceToken } from "./shared";

export async function createGoogleMeetSpace(
  accessToken?: string | null,
): Promise<{ meetingUri: string; meetingCode: string; spaceName: string }> {
  const token = requireWorkspaceToken(accessToken);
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
  const token = requireWorkspaceToken(accessToken);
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
