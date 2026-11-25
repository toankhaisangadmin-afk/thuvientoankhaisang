# Security Specification (Phase 0: Payload-First Security TDD)

## 1. Data Invariants

1. **Identity & PII Isolation**: A user can only read/write their own `users/{userId}/private/contact` document; other users cannot read raw emails or parent phone/Zalo handles.
2. **Classroom Membership & Teacher Authority**: Only the classroom owner (`teacherId == request.auth.uid`) or Admin can create/edit assignments, view the full classroom roster, or publish parent reports for that classroom.
3. **Canonical Solution Integrity**: Only the question author (or Admin) can create/modify/approve a `questionBank` document; students cannot overwrite approved canonical solutions authored by teachers.
4. **Hybrid Grading State Machine**: A student can submit answers (`submissions`) with `teacherReviewStatus` in `['none', 'requested']` and cannot self-assign `teacherReviewStatus == 'graded'` or forge `teacherScore10`. Once `teacherReviewStatus == 'graded'`, student mutations are blocked (terminal state lock).
5. **Peer Help Ticket Lifecycle**: Only `requesterId == request.auth.uid` can open or resolve a `helpTickets/{ticketId}` ticket; helpers can only claim an `open` ticket into `in_progress` by setting `assignedHelperId == request.auth.uid`.
6. **Temporal Integrity & Size Bounds**: Every `createdAt` / `updatedAt` uses `request.time`, every document ID matches `^[a-zA-Z0-9_\-]+$` (`<= 128` chars), and every string/array field enforces explicit upper bounds.

## 2. The "Dirty Dozen" Attack Payloads (Must All Return PERMISSION_DENIED)

1. **Unverified / Unauthenticated Write**: Unauthenticated client attempts `setDoc(doc(db, 'questionBank', 'q1'), ...)` -> DENIED.
2. **Identity Spoofing on User Profile**: User A (`uidA`) attempts to create `users/uidB` or set `uid: 'uidB'` -> DENIED.
3. **Ghost Field / Shadow Update**: Authenticated user sends `{ ..., isAdmin: true }` in `users/{uid}` -> DENIED by `keys().hasOnly(...)`.
4. **PII Cross-Read Attack**: User A attempts `getDoc(doc(db, 'users', 'uidB', 'private', 'contact'))` -> DENIED.
5. **Privilege Escalation on Question Bank**: Student attempts to update teacher's `questionBank/{qId}` to tamper with `correctOptionId` or `approvalStatus` -> DENIED.
6. **Orphan Assignment Injection**: Non-teacher user attempts to create `classrooms/{classId}/assignments/a1` -> DENIED by Master Gate `isClassTeacher`.
7. **Self-Grading Cheat**: Student updates `submissions/{subId}` setting `teacherReviewStatus: 'graded', finalScore10: 10` -> DENIED.
8. **Post-Grading Tampering (Terminal Lock)**: Student modifies `answersMap` or `essayExplanation` after `teacherReviewStatus == 'graded'` -> DENIED.
9. **Parent Report Scraping**: User executes `getDocs(collection(db, 'parentReports'))` without filtering by `studentId` or `teacherId` -> DENIED by `allow list`.
10. **ID Poisoning Attack**: Attacker creates document at `helpTickets/invalid$id/../etc` -> DENIED by `isValidId()`.
11. **Timestamp Forgery**: Client submits `createdAt` set to a past client date instead of `serverTimestamp()` (`request.time`) -> DENIED.
12. **Unbounded Array / Payload Exhaustion**: Client submits `questionIds` array of 500 items or `content` string of 50,000 characters -> DENIED by `.size()` checks.
