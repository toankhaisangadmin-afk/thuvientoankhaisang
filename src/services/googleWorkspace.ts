/**
 * Google Workspace API Facade (Calendar, Meet, Drive, Docs, Slides, Forms, Sheets, Classroom)
 * Modularized under src/infrastructure/google-workspace/ per Clean Architecture.
 * Keeps backward-compatible named exports for presentation features.
 */

export * from "../infrastructure/google-workspace/calendarMeetService";
export * from "../infrastructure/google-workspace/driveDocsService";
export * from "../infrastructure/google-workspace/formsSheetsService";
export * from "../infrastructure/google-workspace/classroomService";
export { googleWorkspaceGateway } from "../infrastructure/google-workspace/GoogleWorkspaceAdapter";
