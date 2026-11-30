/**
 * @tks/infrastructure-workspace — Clean Architecture Adapter implementing IWorkspaceGateway
 */

import type { IWorkspaceGateway } from "../../domain/ports";
import {
  createGoogleClassroomCourseWork,
  createGoogleClassroomMaterial,
  listGoogleClassroomCourses,
  listGoogleClassroomStudents,
  pushGradeToGoogleClassroom,
} from "./classroomService";
import { exportRowsToGoogleSheets } from "./formsSheetsService";

export const googleWorkspaceGateway: IWorkspaceGateway = {
  listCourses: listGoogleClassroomCourses,
  listStudents: listGoogleClassroomStudents,
  createCourseWork: createGoogleClassroomCourseWork,
  createMaterial: createGoogleClassroomMaterial,
  pushGrade: pushGradeToGoogleClassroom,
  exportSheets: exportRowsToGoogleSheets,
};
