-- ==============================================================================
-- TOÁN KHAI SÁNG — CLOUDFLARE D1 MULTI-TENANT K-12 & PRESCHOOL SCHEMA
-- Synchronized canonical root schema.sql for `wrangler d1 execute`
-- ==============================================================================

PRAGMA foreign_keys = ON;

-- 1. Multi-Tenant Organizations
CREATE TABLE IF NOT EXISTS tenants (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  org_type TEXT NOT NULL CHECK (org_type IN ('national_hub', 'school', 'center', 'community')),
  region_code TEXT,
  embed_domain_allowlist TEXT NOT NULL DEFAULT '[]',
  active_stages TEXT NOT NULL DEFAULT '["preschool","primary","middle","high"]',
  config_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 2. Authenticated Users (Firebase / Google Sign-In Identity)
CREATE TABLE IF NOT EXISTS users (
  uid TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL DEFAULT 'tks-national',
  email TEXT NOT NULL,
  display_name TEXT NOT NULL,
  persona_mode TEXT NOT NULL DEFAULT 'student' CHECK (persona_mode IN ('student', 'teacher', 'volunteer', 'parent')),
  is_admin INTEGER NOT NULL DEFAULT 0,
  account_status TEXT NOT NULL DEFAULT 'active' CHECK (account_status IN ('active', 'suspended')),
  access_status TEXT NOT NULL DEFAULT 'pending' CHECK (access_status IN ('pending', 'approved', 'revoked')),
  plan_tier TEXT NOT NULL DEFAULT 'free' CHECK (plan_tier IN ('free', 'paid')),
  identity_status TEXT NOT NULL DEFAULT 'unverified' CHECK (identity_status IN ('unverified', 'pending_review', 'verified', 'rejected')),
  registered_role TEXT CHECK (registered_role IN ('student', 'teacher')),
  school_name TEXT DEFAULT '',
  grade_or_subject TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  verification_detail TEXT DEFAULT '',
  email_verified INTEGER NOT NULL DEFAULT 0,
  registration_completed INTEGER NOT NULL DEFAULT 0,
  approved_by TEXT,
  approved_at TEXT,
  stars INTEGER NOT NULL DEFAULT 0,
  xp INTEGER NOT NULL DEFAULT 0,
  mentor_xp INTEGER NOT NULL DEFAULT 0,
  streak_days INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id)
);
CREATE INDEX IF NOT EXISTS idx_users_tenant ON users(tenant_id);
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);

-- 3. Global K-12 & Preschool Learners (Cross-stage learner identity)
CREATE TABLE IF NOT EXISTS learners (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  student_code TEXT NOT NULL,
  full_name TEXT NOT NULL,
  gender TEXT NOT NULL CHECK (gender IN ('Nam', 'Nữ')),
  date_of_birth TEXT NOT NULL,
  stage TEXT NOT NULL CHECK (stage IN ('preschool', 'primary', 'middle', 'high')),
  card_theme TEXT NOT NULL DEFAULT 'blue',
  classroom_id TEXT NOT NULL,
  class_code_hash TEXT NOT NULL,
  class_name TEXT NOT NULL,
  school_name TEXT NOT NULL,
  school_year TEXT NOT NULL,
  homeroom_teacher_name TEXT NOT NULL,
  attendance_rate_pct REAL NOT NULL DEFAULT 100.0,
  overall_gpa10 REAL NOT NULL DEFAULT 0.0,
  conduct_title TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (tenant_id, student_code),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id)
);
CREATE INDEX IF NOT EXISTS idx_learners_code ON learners(student_code, class_code_hash);

-- 4. Parent-Student Links & Zero-OTP Signed QR Invite Tokens
CREATE TABLE IF NOT EXISTS parent_links (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  parent_uid TEXT NOT NULL,
  parent_email TEXT NOT NULL,
  learner_id TEXT NOT NULL,
  relationship TEXT NOT NULL DEFAULT 'Phụ huynh',
  verified_via TEXT NOT NULL CHECK (verified_via IN ('qr_invite', 'gmail_match', 'admin_assigned')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (parent_uid, learner_id),
  FOREIGN KEY (learner_id) REFERENCES learners(id)
);

CREATE TABLE IF NOT EXISTS qr_invite_tokens (
  token TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  student_code TEXT NOT NULL,
  class_code_hash TEXT NOT NULL,
  student_name TEXT NOT NULL,
  created_by_uid TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_by_uid TEXT,
  used_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 5. K-12 Classrooms & Live Classroom Sessions (Google Meet / Zoom / Livestream)
CREATE TABLE IF NOT EXISTS classrooms (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  teacher_uid TEXT NOT NULL,
  teacher_name TEXT NOT NULL,
  name TEXT NOT NULL,
  code_hash TEXT NOT NULL UNIQUE,
  academic_year TEXT NOT NULL,
  semester TEXT NOT NULL,
  grade INTEGER NOT NULL CHECK (grade >= 0 AND grade <= 12),
  stage TEXT NOT NULL CHECK (stage IN ('preschool', 'primary', 'middle', 'high')),
  member_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id)
);

CREATE TABLE IF NOT EXISTS live_sessions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  classroom_id TEXT NOT NULL,
  classroom_name TEXT NOT NULL,
  title TEXT NOT NULL,
  subject_name TEXT NOT NULL,
  teacher_uid TEXT NOT NULL,
  teacher_name TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('google_meet', 'zoom', 'youtube_live')),
  meeting_url TEXT NOT NULL,
  meeting_code TEXT,
  passcode_encrypted TEXT,
  calendar_event_id TEXT,
  is_livestream INTEGER NOT NULL DEFAULT 0,
  scheduled_start TEXT NOT NULL,
  scheduled_end TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'live', 'ended')),
  attendee_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_live_sessions_tenant_cls ON live_sessions(tenant_id, classroom_id);

CREATE TABLE IF NOT EXISTS live_session_attendance (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  learner_id TEXT NOT NULL,
  learner_name TEXT NOT NULL,
  checked_in_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (session_id, learner_id),
  FOREIGN KEY (session_id) REFERENCES live_sessions(id) ON DELETE CASCADE
);

-- 6. Unified Gradebooks (TT27 Primary + TT22 Secondary + Preschool), Attendance & Leave
CREATE TABLE IF NOT EXISTS subject_grades (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  learner_id TEXT NOT NULL,
  semester TEXT NOT NULL CHECK (semester IN ('HK1', 'HK2', 'CA_NAM')),
  school_year TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  subject_name TEXT NOT NULL,
  teacher_name TEXT NOT NULL,
  grading_standard TEXT NOT NULL CHECK (grading_standard IN ('preschool_milestone', 'tt27_competency', 'tt22_score10')),
  star_rating INTEGER NOT NULL CHECK (star_rating BETWEEN 1 AND 3),
  rating_label TEXT NOT NULL,
  regular_scores_json TEXT NOT NULL DEFAULT '[]',
  midterm_score REAL,
  final_score REAL,
  average_score REAL NOT NULL,
  teacher_comment TEXT NOT NULL DEFAULT '',
  weak_micro_skills_json TEXT NOT NULL DEFAULT '[]',
  recommended_exam_id TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (learner_id) REFERENCES learners(id)
);

CREATE TABLE IF NOT EXISTS attendance_logs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  learner_id TEXT NOT NULL,
  log_date TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('present', 'late', 'excused_absent', 'unexcused_absent')),
  check_in_time TEXT,
  check_out_time TEXT,
  teacher_daily_note TEXT,
  periods_json TEXT NOT NULL DEFAULT '[]',
  UNIQUE (learner_id, log_date)
);

CREATE TABLE IF NOT EXISTS leave_requests (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  learner_id TEXT NOT NULL,
  from_date TEXT NOT NULL,
  to_date TEXT NOT NULL,
  session TEXT NOT NULL CHECK (session IN ('CA_NGAY', 'BUOI_SANG', 'BUOI_CHIEU')),
  reason_category TEXT NOT NULL,
  reason_detail TEXT NOT NULL,
  approval_status TEXT NOT NULL DEFAULT 'pending' CHECK (approval_status IN ('pending', 'approved', 'rejected')),
  approved_by_uid TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 7. Preschool & Boarding Suite (WHO Growth, Nutrition, Medicine, Authorized Pickup)
CREATE TABLE IF NOT EXISTS preschool_growth_logs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  learner_id TEXT NOT NULL,
  measure_month TEXT NOT NULL,
  weight_kg REAL NOT NULL,
  height_cm REAL NOT NULL,
  bmi REAL NOT NULL,
  classification TEXT NOT NULL,
  health_note TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS preschool_medicine_tickets (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  learner_id TEXT NOT NULL,
  ticket_date TEXT NOT NULL,
  symptoms TEXT NOT NULL,
  medicine_list TEXT NOT NULL,
  dosage_time TEXT NOT NULL,
  parent_note TEXT,
  nurse_confirmed INTEGER NOT NULL DEFAULT 0,
  confirmed_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 8. Deduplicated Parent Inbox (Idempotency Key enforced)
CREATE TABLE IF NOT EXISTS inbox_messages (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  tenant_id TEXT NOT NULL,
  learner_id TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('OTT', 'SMS', 'AI_ALERT')),
  category TEXT NOT NULL,
  sender_name TEXT NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  is_read INTEGER NOT NULL DEFAULT 0,
  action_link_tab TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 9. Tuition Invoices & Server-Verified Payment Webhooks
CREATE TABLE IF NOT EXISTS tuition_invoices (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  learner_id TEXT NOT NULL,
  student_code TEXT NOT NULL,
  billing_month TEXT NOT NULL,
  due_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'unpaid' CHECK (status IN ('unpaid', 'paid')),
  bank_bin TEXT NOT NULL,
  bank_name TEXT NOT NULL,
  bank_account_no TEXT NOT NULL,
  bank_account_name TEXT NOT NULL,
  items_json TEXT NOT NULL,
  total_amount_vnd INTEGER NOT NULL,
  payment_method TEXT,
  transaction_ref TEXT,
  paid_at TEXT
);

CREATE TABLE IF NOT EXISTS payment_webhook_logs (
  id TEXT PRIMARY KEY,
  invoice_id TEXT NOT NULL,
  transaction_ref TEXT NOT NULL UNIQUE,
  amount_vnd INTEGER NOT NULL,
  signature_verified INTEGER NOT NULL,
  raw_payload TEXT NOT NULL,
  received_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 10. Standardized Federated Library: Exams, Questions, N-N Links, Import Batches & R2 Media Assets
CREATE TABLE IF NOT EXISTS exams (
  id TEXT PRIMARY KEY,
  slug TEXT,
  content_hash TEXT,
  tenant_id TEXT NOT NULL,
  visibility_scope TEXT NOT NULL DEFAULT 'federated_global' CHECK (visibility_scope IN ('tenant_only', 'federated_global', 'classroom_only', 'private_draft')),
  approval_status TEXT NOT NULL DEFAULT 'approved' CHECK (approval_status IN ('draft', 'pending_review', 'approved', 'archived')),
  author_uid TEXT NOT NULL DEFAULT 'system',
  author_name TEXT NOT NULL DEFAULT 'Thư viện Toán Khai Sáng',
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  stage TEXT NOT NULL DEFAULT 'high',
  grade INTEGER NOT NULL DEFAULT 12,
  subject_id TEXT NOT NULL DEFAULT 'math',
  curriculum TEXT NOT NULL DEFAULT 'GDPT_2018',
  purpose_code TEXT NOT NULL DEFAULT 'OTHER',
  purpose_label TEXT,
  year INTEGER,
  source_type TEXT NOT NULL DEFAULT 'legacy_import',
  origin_source TEXT NOT NULL DEFAULT 'azota_seed',
  duration_minutes INTEGER NOT NULL DEFAULT 90,
  question_count INTEGER NOT NULL DEFAULT 0,
  part_counts_json TEXT NOT NULL DEFAULT '{"mcq":0,"trueFalse":0,"shortAnswer":0,"essay":0,"total":0}',
  tags_json TEXT NOT NULL DEFAULT '[]',
  payload_r2_key TEXT,
  external_pdf_url TEXT,
  external_word_url TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  avg_score10 REAL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_exams_library_filter ON exams(visibility_scope, approval_status, grade, subject_id);
CREATE INDEX IF NOT EXISTS idx_exams_content_hash ON exams(content_hash);

CREATE TABLE IF NOT EXISTS questions (
  id TEXT PRIMARY KEY,
  exam_id TEXT,
  content_hash TEXT,
  legacy_id TEXT,
  tenant_id TEXT NOT NULL,
  visibility_scope TEXT NOT NULL DEFAULT 'federated_global' CHECK (visibility_scope IN ('tenant_only', 'federated_global', 'classroom_only', 'private_draft')),
  approval_status TEXT NOT NULL DEFAULT 'approved' CHECK (approval_status IN ('draft', 'pending_review', 'approved', 'archived')),
  author_uid TEXT NOT NULL DEFAULT 'system',
  author_name TEXT NOT NULL DEFAULT 'Thư viện Toán Khai Sáng',
  parent_question_id TEXT,
  curriculum TEXT NOT NULL DEFAULT 'GDPT_2018',
  stage TEXT NOT NULL DEFAULT 'high',
  grade INTEGER NOT NULL DEFAULT 12,
  subject_id TEXT NOT NULL DEFAULT 'math',
  chapter TEXT NOT NULL DEFAULT '',
  topic TEXT,
  micro_skill TEXT NOT NULL DEFAULT '',
  tags_json TEXT NOT NULL DEFAULT '[]',
  format TEXT NOT NULL CHECK (format IN ('mcq', 'true_false', 'short_answer', 'essay')),
  question_type TEXT NOT NULL DEFAULT 'calculation',
  difficulty TEXT NOT NULL DEFAULT 'thong_hieu',
  content TEXT NOT NULL,
  options_json TEXT,
  answer_key TEXT NOT NULL,
  explanation TEXT,
  structured_explanation_json TEXT,
  media_asset_ids_json TEXT NOT NULL DEFAULT '[]',
  media_urls_json TEXT NOT NULL DEFAULT '[]',
  year INTEGER,
  source_label TEXT,
  origin_source TEXT NOT NULL DEFAULT 'azota_seed',
  version INTEGER NOT NULL DEFAULT 1,
  usage_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_questions_scope_grade ON questions(visibility_scope, grade, subject_id);
CREATE INDEX IF NOT EXISTS idx_questions_taxonomy ON questions(approval_status, grade, subject_id, format, difficulty);
CREATE INDEX IF NOT EXISTS idx_questions_content_hash ON questions(content_hash);
CREATE INDEX IF NOT EXISTS idx_questions_author ON questions(author_uid, updated_at);

CREATE TABLE IF NOT EXISTS exam_question_links (
  exam_id TEXT NOT NULL,
  question_id TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 1,
  part_group INTEGER NOT NULL DEFAULT 1,
  points REAL NOT NULL DEFAULT 0.25,
  PRIMARY KEY (exam_id, question_id)
);
CREATE INDEX IF NOT EXISTS idx_exam_links_question ON exam_question_links(question_id);

CREATE TABLE IF NOT EXISTS library_import_batches (
  id TEXT PRIMARY KEY,
  source_format TEXT NOT NULL,
  source_name TEXT NOT NULL,
  imported_by_uid TEXT NOT NULL,
  imported_by_name TEXT NOT NULL,
  tenant_id TEXT NOT NULL DEFAULT 'tks-national',
  exams_added INTEGER NOT NULL DEFAULT 0,
  questions_added INTEGER NOT NULL DEFAULT 0,
  questions_skipped INTEGER NOT NULL DEFAULT 0,
  r2_archive_key TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS media_assets (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  public_url TEXT NOT NULL,
  source_url TEXT,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  sha256 TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'public_cdn' CHECK (visibility IN ('public_cdn', 'private_signed')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_media_source_url ON media_assets(source_url);

-- 11. Two-Tier AI Token Optimization Cache Index
CREATE TABLE IF NOT EXISTS ai_response_cache (
  cache_key TEXT PRIMARY KEY,
  question_id TEXT,
  mode TEXT NOT NULL,
  model_used TEXT NOT NULL,
  response_text TEXT NOT NULL,
  hit_count INTEGER NOT NULL DEFAULT 1,
  estimated_tokens_saved INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_hit_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 12. Cross-Device External Class & Google Workspace Sync Map (per Teacher UID)
CREATE TABLE IF NOT EXISTS external_class_links (
  teacher_uid TEXT PRIMARY KEY,
  sync_map_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 13. Idempotent Offline Exam Submissions Sync Queue
CREATE TABLE IF NOT EXISTS offline_submissions (
  idempotency_key TEXT PRIMARY KEY,
  user_uid TEXT NOT NULL,
  exam_id TEXT NOT NULL,
  exam_title TEXT NOT NULL,
  score10 REAL NOT NULL,
  total_questions INTEGER NOT NULL DEFAULT 0,
  answers_json TEXT NOT NULL DEFAULT '{}',
  completed_at TEXT NOT NULL,
  synced_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_offline_sub_user ON offline_submissions(user_uid, completed_at);

-- 14. Teacher Lesson Plans (CV 5512 Phu Luc IV) & Edge Sharing
CREATE TABLE IF NOT EXISTS lesson_plans (
  id TEXT PRIMARY KEY,
  author_uid TEXT NOT NULL,
  author_name TEXT NOT NULL,
  tenant_id TEXT NOT NULL DEFAULT 'tks-national',
  subject_name TEXT NOT NULL,
  grade_level TEXT NOT NULL,
  textbook_series TEXT NOT NULL,
  lesson_title TEXT NOT NULL,
  duration_periods INTEGER NOT NULL DEFAULT 2,
  objectives_json TEXT NOT NULL DEFAULT '{}',
  equipment_text TEXT NOT NULL DEFAULT '',
  activities_json TEXT NOT NULL DEFAULT '{}',
  homework_text TEXT NOT NULL DEFAULT '',
  quick_quiz_seeds_json TEXT NOT NULL DEFAULT '[]',
  google_doc_url TEXT,
  google_slides_url TEXT,
  share_slug TEXT UNIQUE,
  is_shared INTEGER NOT NULL DEFAULT 0,
  remix_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_lesson_plans_author ON lesson_plans(author_uid, updated_at);

-- 15. Viral Colleague & Student Shared Resources (1-Click Remix Link + QR)
CREATE TABLE IF NOT EXISTS shared_resources (
  id TEXT PRIMARY KEY,
  share_slug TEXT NOT NULL UNIQUE,
  resource_type TEXT NOT NULL CHECK (resource_type IN ('lesson_plan', 'exam_matrix', 'material')),
  author_uid TEXT NOT NULL,
  author_name TEXT NOT NULL,
  title TEXT NOT NULL,
  subject_name TEXT NOT NULL,
  grade_level TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  payload_json TEXT NOT NULL DEFAULT '{}',
  google_drive_url TEXT,
  allow_remix INTEGER NOT NULL DEFAULT 1,
  view_count INTEGER NOT NULL DEFAULT 0,
  remix_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_shared_resources_slug ON shared_resources(share_slug);

-- 16. Edge Admin Showcase & Resource Items (D1 + KV + R2 CRUD)
CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  description TEXT,
  image_url TEXT,
  status TEXT DEFAULT 'active',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 17. Global System Settings (Feature Entitlements Free/Paid Config)
CREATE TABLE IF NOT EXISTS system_settings (
  setting_key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_by TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
