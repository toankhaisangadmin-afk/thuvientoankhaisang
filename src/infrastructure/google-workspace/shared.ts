/**
 * @tks/infrastructure-workspace — Shared OAuth RAM Token Helper
 */

import { getWorkspaceAccessToken } from "../../lib/firebase";

export function requireWorkspaceToken(explicitToken?: string | null): string {
  const token = explicitToken || getWorkspaceAccessToken();
  if (!token) {
    throw new Error(
      "Chưa kết nối quyền Google Workspace trong phiên này. Vui lòng nhấn 'Kết nối Google Workspace'.",
    );
  }
  return token;
}
