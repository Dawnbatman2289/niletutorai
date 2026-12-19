export type UserRole = "student" | "moderator" | "admin";
export type MaterialType = "lecture_slide" | "past_question" | "handout";
export type ApprovalStatus = "pending" | "approved" | "rejected";
export type FileStatus = "uploaded" | "extracting" | "ready" | "failed";
export type PageExtractMethod = "text" | "ocr";

export interface Profile {
  id: string;
  full_name: string;
  matric_no: string | null;
  department: string;
  level: number | null;
  role: UserRole;
  confirmed_18_plus: boolean;
  confirmed_18_plus_at: string | null;
  privacy_accepted_at: string | null;
  ai_notice_accepted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Course {
  id: string;
  code: string;
  title: string;
  level: number;
  semester: "first" | "second" | null;
  created_at: string;
}

export interface FileRecord {
  id: string;
  sha256: string;
  storage_path: string;
  byte_size: number;
  page_count: number;
  status: FileStatus;
  failure_reason: string | null;
  next_page_to_process: number;
  uploaded_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface FilePage {
  id: string;
  file_id: string;
  page_number: number;
  text: string;
  method: PageExtractMethod;
  created_at: string;
}

export interface Material {
  id: string;
  course_id: string;
  file_id: string;
  uploaded_by: string | null;
  title: string;
  material_type: MaterialType;
  approval_status: ApprovalStatus;
  rejection_reason: string | null;
  rights_confirmed_at: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
}

export interface MaterialWithFile extends Material {
  files: Pick<
    FileRecord,
    "id" | "sha256" | "byte_size" | "page_count" | "status" | "failure_reason" | "next_page_to_process"
  > | null;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    retryAfter?: number;
  };
}
