export type UserRole = 'candidate' | 'recruiter' | 'admin';
export type UserStatus = 'active' | 'inactive' | 'suspended';
export type CompanyRole = 'admin' | 'recruiter' | 'junior_hr';

export interface UserExperience {
  id?: string;
  candidateId?: string;
  title: string;
  company: string;
  period?: string;
  description?: string;
  location?: string;
  employmentType?: string;
  startDate?: string;
  endDate?: string;
  isCurrent?: boolean;
  currentlyWorking?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface UserEducation {
  id?: string;
  candidateId?: string;
  degree: string;
  school?: string;
  institution?: string;
  year?: string;
  fieldOfStudy?: string;
  startDate?: string;
  endDate?: string;
  isCurrent?: boolean;
  grade?: string;
  description?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface User {
  id: string;
  email: string;
  password?: string;
  name: string;
  role: UserRole;
  companyRole?: CompanyRole;
  status: UserStatus;
  tokenVersion?: number;
  emailVerified?: boolean;
  emailVerifiedAt?: string;
  mustChangePassword?: boolean;
  lastLoginAt?: string;
  passwordChangedAt?: string;
  avatarUrl?: string;
  companyId?: string;
  companyName?: string;
  phone?: string;
  contactNumber?: string;
  title?: string;
  designation?: string;
  location?: string;
  bio?: string;
  dateOfBirth?: string;
  gender?: string;
  skills?: string[];
  certifications?: string[];
  experience?: UserExperience[];
  education?: UserEducation[];
  resumeUrl?: string;
  resumeOriginalName?: string;
  parsedResumeData?: ParsedResumeData;
  extractedProfile?: ExtractedCandidateProfile;
  isProfileVerified?: boolean;
  verifiedById?: string;
  verifiedByName?: string;
  verifiedAt?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface CandidateProfile {
  id: string;
  userId: string;
  name: string;
  email: string;
  phone?: string;
  dateOfBirth?: string;
  gender?: string;
  title?: string;
  location?: string;
  bio?: string;
  skills?: string[];
  experience?: UserExperience[];
  education?: UserEducation[];
  resumeUrl?: string;
  resumeOriginalName?: string;
  avatarUrl?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface PasswordResetToken {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: string;
  usedAt?: string | null;
  createdAt: string;
}

export interface RevokedToken {
  id: string;
  tokenJti: string;
  expiresAt: string;
  createdAt: string;
}

export type OtpPurpose = 'REGISTER_VERIFY' | 'CHANGE_PASSWORD' | 'FORGOT_PASSWORD' | 'JUNIOR_HR_VERIFY';

export interface EmailOtpVerification {
  id: string;
  userId: string;
  email: string;
  purpose: OtpPurpose;
  otpHash: string;
  tokenHash?: string | null;
  attempts: number;
  maxAttempts: number;
  expiresAt: string;
  verifiedAt?: string | null;
  usedAt?: string | null;
  createdAt: string;
}

export interface JobAlertNotification {
  id: string;
  jobId: string;
  candidateId: string;
  alertId?: string | null;
  recipientEmail: string;
  status: 'pending' | 'sent' | 'failed';
  attempts: number;
  lastError?: string | null;
  sentAt?: string | null;
  createdAt: string;
}

export interface ExtractedExperienceItem {
  company: string;
  title: string;
  duration: string;
  startDate?: string;
  endDate?: string;
  isCurrent?: boolean;
  description?: string;
  responsibilities?: string[];
  technologies?: string[];
  achievements?: string[];
}

export interface ExtractedEducationItem {
  degree: string;
  institution: string;
  year: string;
  qualification?: string;
  fieldOfStudy?: string;
  startDate?: string;
  endDate?: string;
  status?: 'Completed' | 'Pursuing' | string;
  grade?: string;
}

export interface ExtractedProjectItem {
  name: string;
  description: string;
  technologies?: string[];
  link?: string;
}

export interface CategorizedSkills {
  programmingLanguages: string[];
  frameworks: string[];
  cloudPlatforms: string[];
  devOpsTools: string[];
  databases: string[];
  networking: string[];
  tools?: string[];
  softSkills?: string[];
  other: string[];
}

export type ExtractionStatus =
  | 'PENDING'
  | 'PROCESSING'
  | 'COMPLETED'
  | 'FAILED'
  | 'pending'
  | 'processing'
  | 'completed'
  | 'failed';

export interface ExtractedCandidateProfile {
  fullName: string;
  email: string;
  phone: string;
  location: string;
  linkedinUrl?: string | null;
  linkedInUrl?: string | null;
  githubUrl?: string | null;
  portfolioUrl?: string | null;

  summary: string;
  currentTitle?: string | null;
  currentJobTitle?: string | null;
  totalYearsExperience?: number | null;
  experience: ExtractedExperienceItem[];

  education: ExtractedEducationItem[];

  skills: string[];
  softSkills?: string[];
  categorizedSkills?: CategorizedSkills;
  skillsCategorized?: CategorizedSkills;

  certifications: string[];
  projects?: ExtractedProjectItem[];
  languages?: string[];
  achievements?: string[];

  extractedText?: string;
  rawTextPreview?: string;
  confidence?: number;
  modelUsed?: string;
  extractedAt: string;

  // Recruiter correction & audit tracking
  isCorrected?: boolean;
  correctedAt?: string;
  correctedById?: string;
  correctedByName?: string;
  originalExtractedData?: ExtractedCandidateProfile;
}

export interface CandidateExtractionResponse {
  candidateId: string;
  resumeId: string | null;
  filename: string;
  status: ExtractionStatus;
  reviewStatus?: 'Pending' | 'Extracted' | 'Reviewed';
  isVerified: boolean;
  isCorrected?: boolean;
  correctedById?: string;
  correctedByName?: string;
  correctedAt?: string;
  verifiedById?: string;
  verifiedByName?: string;
  verifiedAt?: string;
  extractedData: ExtractedCandidateProfile;
  originalExtractedData?: ExtractedCandidateProfile;
  error?: string;
}

export interface ParsedResumeData {
  fullName: string;
  email: string;
  phone: string;
  summary: string;
  extractedSkills: string[];
  experienceYears: number;
  educationLevel: string;
  extractedAt: string;
}

export interface Company {
  id: string;
  name: string;
  description: string;
  logo: string;
  website: string;
  email?: string;
  contactNumber?: string;
  phone?: string;
  address?: string;
  location: string;
  industry: string;
  size: string;
  verified: boolean;
  status?: 'active' | 'suspended';
  createdAt: string;
  updatedAt?: string;
}

export interface JobCategory {
  id: string;
  name: string;
  description: string;
  icon: string;
  jobCount: number;
  isActive?: boolean;
}

export type WorkplaceType = 'Remote' | 'On-site' | 'Hybrid';
export type JobType = 'Full-time' | 'Part-time' | 'Contract' | 'Internship';
export type ExperienceLevel = 'Entry-level' | 'Mid-level' | 'Senior' | 'Lead / Principal';
export type JobStatus = 'active' | 'closed' | 'draft';

export interface Job {
  id: string;
  title: string;
  companyId: string;
  companyName: string;
  companyLogo?: string;
  recruiterId: string;
  recruiterName: string;
  categoryId: string;
  categoryName: string;
  location: string;
  workplaceType: WorkplaceType;
  jobType: JobType;
  experienceLevel: ExperienceLevel;
  salaryMin: number;
  salaryMax: number;
  salaryCurrency: string;
  description: string;
  requirements: string[];
  skills: string[];
  benefits: string[];
  status: JobStatus;
  isFeatured: boolean;
  applicantsCount: number;
  viewsCount: number;
  deletedAt?: string | null;
  deletedBy?: string | null;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
}

export type ApplicationStage = 'Applied' | 'Screening' | 'Interview' | 'Offer' | 'Hired' | 'Rejected';

export interface StageTimelineItem {
  stage: ApplicationStage;
  previousStage?: ApplicationStage | 'None';
  changedBy: string;
  changedByName: string;
  changedAt: string;
  comment?: string;
  reason?: string;
  isAdminOverride?: boolean;
}

export interface ApplicationStatusHistory {
  id: string;
  applicationId: string;
  previousStatus: ApplicationStage | 'None';
  newStatus: ApplicationStage;
  changedBy: string;
  changedByName: string;
  timestamp: string;
  reason?: string;
  comments?: string;
  isAdminOverride?: boolean;
  interviewDate?: string;
  interviewType?: 'Video Call' | 'Technical Round' | 'On-site' | 'HR Discussion';
}

export type MatchCategory = 'Excellent Match' | 'Good Match' | 'Moderate Match' | 'Low Match';

export interface MatchDetails {
  score: number;
  category?: MatchCategory;
  matchedSkills: string[];
  missingSkills: string[];
  skillScore: number; // 0-100 (40% weight)
  experienceScore: number; // 0-100 (25% weight)
  educationScore?: number; // 0-100 (15% weight)
  certificationsScore?: number; // 0-100 (10% weight)
  additionalScore?: number; // 0-100 (10% weight)
  relevantExperience?: string[];
  matchingCertifications?: string[];
  missingQualifications?: string[];
  analysisNotes: string;
}

export interface CandidateJobMatch {
  rank: number;
  candidateId: string;
  candidateName: string;
  candidateEmail: string;
  candidateTitle?: string;
  candidateAvatar?: string;
  candidateLocation?: string;
  candidatePhone?: string;
  jobId: string;
  jobTitle: string;
  companyName: string;
  applicationId?: string;
  applicationStage?: ApplicationStage;
  appliedDate?: string;
  matchScore: number;
  matchCategory: MatchCategory;
  matchDetails: MatchDetails;
}

export interface SkillComparisonResult {
  candidateId: string;
  candidateName: string;
  jobId: string;
  jobTitle: string;
  matchingPercentage: number;
  totalRequiredSkills: number;
  matchedCount: number;
  missingCount: number;
  additionalCount: number;
  matchedSkills: string[];
  missingSkills: string[];
  additionalSkills: string[];
  applicationId?: string;
  applicationStage?: ApplicationStage;
}

export interface Application {
  id: string;
  jobId: string;
  jobTitle: string;
  companyId?: string;
  companyName: string;
  candidateId: string;
  candidateName: string;
  candidateEmail: string;
  candidatePhone?: string;
  candidateAvatar?: string;
  candidateTitle?: string;
  resumeUrl: string;
  coverLetter?: string;
  stage: ApplicationStage;
  matchScore: number;
  matchDetails: MatchDetails;
  recruiterNotes: string;
  assignedRecruiterId?: string;
  assignedRecruiterName?: string;
  interviewDate?: string;
  interviewType?: 'Video Call' | 'Technical Round' | 'On-site' | 'HR Discussion';
  timeline: StageTimelineItem[];
  createdAt: string;
  updatedAt: string;
}

export interface ReportedJob {
  id: string;
  jobId: string;
  jobTitle: string;
  companyName: string;
  reportedByUserId: string;
  reportedByName: string;
  reason: string;
  details: string;
  status: 'pending' | 'resolved' | 'dismissed';
  reviewedByUserId?: string;
  reviewedByName?: string;
  adminAction?: 'deactivate_job' | 'restore_job' | 'dismiss' | 'resolve';
  adminReason?: string;
  reviewedAt?: string;
  createdAt: string;
}

export interface JobAlert {
  id: string;
  userId: string;
  title: string;
  keywords: string;
  category: string;
  location: string;
  jobType: string;
  frequency: 'daily' | 'weekly';
  isActive: boolean;
  createdAt: string;
}

export interface SystemStats {
  totalUsers: number;
  totalCandidates: number;
  totalRecruiters: number;
  totalCompanies: number;
  totalJobs: number;
  activeJobs: number;
  totalApplications: number;
  pendingReports: number;
  stageCounts: Record<ApplicationStage, number>;
  topSkillsInDemand: { skill: string; count: number }[];
  timeToHireDaysAverage: number;
}

// ─── Match Results ────────────────────────────────────────────────────────────

export interface MatchResult {
  id: string;
  applicationId: string;
  candidateId: string;
  jobId: string;
  /** true = this is the most recent calculation; false = historical */
  isLatest: boolean;
  overallScore: number;
  skillScore: number;
  experienceScore: number;
  educationScore: number;
  matchedSkills?: string[];
  missingSkills?: string[];
  analysisNotes?: string;
  recruiterOverride?: number;
  overrideById?: string;
  overrideReason?: string;
  computedAt: string;
  createdAt: string;
}

// ─── Resume Documents (Blob Storage versions) ────────────────────────────────

export type ResumeUploadStatus = 'uploaded' | 'failed' | 'deleted';

export interface ResumeDocument {
  id: string;
  candidateId: string;
  originalFilename: string;
  blobName: string;
  containerName: string;
  fileExtension: string;
  mimeType: string;
  fileSizeBytes: number;
  checksumSha256: string;
  uploadStatus: ResumeUploadStatus;
  isCurrent: boolean;
  extractionStatus?: ExtractionStatus;
  extractedData?: ExtractedCandidateProfile;
  extractionError?: string;
  isVerified?: boolean;
  isCorrected?: boolean;
  correctedAt?: string;
  correctedById?: string;
  correctedByName?: string;
  originalExtractedData?: ExtractedCandidateProfile;
  verifiedById?: string;
  verifiedByName?: string;
  verifiedAt?: string;
  uploadedAt: string;
  createdAt: string;
}

// ─── Activity Log / Audit Trail ─────────────────────────────────────────────

export type ActivityAction = 'CREATE' | 'UPDATE' | 'DELETE';

export interface ActivityLog {
  id: string;
  companyId: string;
  actorUserId: string;
  actorName: string;
  action: ActivityAction;
  module: string;
  recordId: string;
  recordName: string;
  oldValues?: Record<string, any> | null;
  newValues?: Record<string, any> | null;
  createdAt: string;
}

export interface ActivityLogFilter {
  companyId?: string;
  action?: ActivityAction | string;
  module?: string;
  actor?: string;
  actorUserId?: string;
  startDate?: string;
  endDate?: string;
  page?: number;
  limit?: number;
}

export interface ActivityLogsResponse {
  logs: ActivityLog[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

// ─── Candidate Education & Experience ────────────────────────────────────────

export interface CandidateEducation {
  id: string;
  candidateId: string;
  institution: string;
  degree: string;
  fieldOfStudy?: string;
  startDate?: string;
  endDate?: string;
  isCurrent?: boolean;
  grade?: string;
  description?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface CandidateExperience {
  id: string;
  candidateId: string;
  company: string;
  title: string;
  employmentType?: string;
  location?: string;
  startDate?: string;
  endDate?: string;
  isCurrent?: boolean;
  description?: string;
  createdAt?: string;
  updatedAt?: string;
}
