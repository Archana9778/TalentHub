import fs from 'fs';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';
import {
  User,
  Company,
  JobCategory,
  Job,
  Application,
  ReportedJob,
  JobAlert,
  ApplicationStatusHistory,
  PasswordResetToken,
  RevokedToken,
  ResumeDocument,
  CandidateEducation,
  CandidateExperience,
  ActivityLog,
  ActivityLogFilter,
  ExtractionStatus,
  ExtractedCandidateProfile,
  OtpPurpose,
  EmailOtpVerification,
  JobAlertNotification,
} from '../types';
import {
  initialUsers,
  initialCompanies,
  initialCategories,
  initialJobs,
  initialApplications,
  initialReportedJobs,
  initialJobAlerts,
  initialApplicationStageHistory,
} from './seedData';
import { config } from '../config';
import { mysqlDb } from './mysql';
import { mysqlRepository } from './mysqlRepository';

interface DatabaseSchema {
  users: User[];
  companies: Company[];
  categories: JobCategory[];
  jobs: Job[];
  applications: Application[];
  reportedJobs: ReportedJob[];
  jobAlerts: JobAlert[];
  applicationStageHistory: ApplicationStatusHistory[];
  passwordResetTokens: PasswordResetToken[];
  revokedTokens: RevokedToken[];
  resumeDocuments: ResumeDocument[];
  activityLogs: ActivityLog[];
  emailOtpVerifications?: EmailOtpVerification[];
  jobAlertNotifications?: JobAlertNotification[];
}

class DatabaseManager {
  private data: DatabaseSchema;
  private filePath: string;

  constructor() {
    this.filePath = path.join(config.dataDir, 'talenthub-db.json');
    this.data = {
      users: [],
      companies: [],
      categories: [],
      jobs: [],
      applications: [],
      reportedJobs: [],
      jobAlerts: [],
      applicationStageHistory: [],
      passwordResetTokens: [],
      revokedTokens: [],
      resumeDocuments: [],
      activityLogs: [],
    };
    if (config.dbMode === 'json') this.initJson();
  }

  async initialize(): Promise<void> {
    if (config.dbMode === 'json') {
      console.log('[TalentHub DB] Operating with Embedded Local Persistence Engine.');
      return;
    }

    await mysqlDb.initialize();
    console.log('[TalentHub DB] Connected to the required MySQL database.');
  }

  get isMysql(): boolean {
    return config.dbMode === 'mysql' && mysqlDb.connected;
  }

  async checkHealth(): Promise<boolean> {
    if (config.dbMode === 'json') return true;
    return mysqlDb.checkHealth();
  }

  private initJson() {
    if (!fs.existsSync(config.dataDir)) {
      fs.mkdirSync(config.dataDir, { recursive: true });
    }
    if (!fs.existsSync(config.uploadDir)) {
      fs.mkdirSync(config.uploadDir, { recursive: true });
    }

    if (fs.existsSync(this.filePath)) {
      try {
        const raw = fs.readFileSync(this.filePath, 'utf-8');
        this.data = JSON.parse(raw);
        console.log(`[TalentHub DB] Loaded existing database from ${this.filePath}`);
        if (!Array.isArray(this.data.passwordResetTokens)) this.data.passwordResetTokens = [];
        if (!Array.isArray(this.data.revokedTokens)) this.data.revokedTokens = [];
        if (!Array.isArray(this.data.resumeDocuments)) this.data.resumeDocuments = [];
        if (!Array.isArray(this.data.activityLogs)) this.data.activityLogs = [];
        if (!Array.isArray(this.data.applicationStageHistory)) {
          this.data.applicationStageHistory = [...initialApplicationStageHistory];
        }
        this.upgradeSchemaIfNeeded();
      } catch (err) {
        console.error('[TalentHub DB] Error reading existing database. Re-seeding...', err);
        this.seedJson();
      }
    } else {
      console.log('[TalentHub DB] Initializing fresh database with seed data...');
      this.seedJson();
    }
  }

  private upgradeSchemaIfNeeded() {
    let modified = false;

    if (!Array.isArray(this.data.applicationStageHistory)) {
      this.data.applicationStageHistory = [...initialApplicationStageHistory];
      modified = true;
    }

    if (!Array.isArray(this.data.resumeDocuments)) {
      this.data.resumeDocuments = [];
      modified = true;
    }

    if (!Array.isArray(this.data.passwordResetTokens)) {
      this.data.passwordResetTokens = [];
      modified = true;
    }

    if (!Array.isArray(this.data.revokedTokens)) {
      this.data.revokedTokens = [];
      modified = true;
    }

    if (!Array.isArray(this.data.activityLogs)) {
      this.data.activityLogs = [];
      modified = true;
    }

    // Ensure all seed companies exist or have missing fields
    for (const initComp of initialCompanies) {
      const existing = this.data.companies.find((c) => c.id === initComp.id);
      if (!existing) {
        this.data.companies.push(initComp);
        modified = true;
      } else {
        if (!existing.email && initComp.email) {
          existing.email = initComp.email;
          modified = true;
        }
        if (!existing.contactNumber && initComp.contactNumber) {
          existing.contactNumber = initComp.contactNumber;
          existing.phone = initComp.contactNumber;
          modified = true;
        }
        if (!existing.address && initComp.address) {
          existing.address = initComp.address;
          modified = true;
        }
      }
    }

    // Ensure seed recruiters exist
    for (const initUser of initialUsers) {
      const existing = this.data.users.find((u) => u.id === initUser.id);
      if (!existing) {
        this.data.users.push(initUser);
        modified = true;
      } else {
        if (initUser.role === 'recruiter') {
          if (!existing.companyRole) {
            existing.companyRole = initUser.companyRole || 'admin';
            modified = true;
          }
          if (!existing.contactNumber) {
            existing.contactNumber = initUser.contactNumber || existing.phone;
            modified = true;
          }
          if (!existing.designation) {
            existing.designation = initUser.designation || existing.title;
            modified = true;
          }
        }
      }
    }

    // Ensure applications have companyId and assignedRecruiter
    for (const app of this.data.applications) {
      if (!app.companyId) {
        const job = this.data.jobs.find((j) => j.id === app.jobId);
        if (job) {
          app.companyId = job.companyId;
          app.companyName = job.companyName;
          app.assignedRecruiterId = job.recruiterId;
          app.assignedRecruiterName = job.recruiterName;
          modified = true;
        }
      }
    }

    if (modified) {
      this.persistJson();
    }
  }

  private seedJson() {
    this.data = {
      users: [...initialUsers],
      companies: [...initialCompanies],
      categories: [...initialCategories],
      jobs: [...initialJobs],
      applications: [...initialApplications],
      reportedJobs: [...initialReportedJobs],
      jobAlerts: [...initialJobAlerts],
      applicationStageHistory: [...initialApplicationStageHistory],
      passwordResetTokens: [],
      revokedTokens: [],
      resumeDocuments: [],
      activityLogs: [],
    };
    this.persistJson();
  }

  private persistJson(rethrow = false) {
    try {
      const payload = JSON.stringify(this.data, null, 2);
      const tempPath = `${this.filePath}.tmp`;
      try {
        fs.writeFileSync(tempPath, payload, 'utf-8');
        fs.copyFileSync(tempPath, this.filePath);
        try { fs.unlinkSync(tempPath); } catch {}
      } catch {
        fs.writeFileSync(this.filePath, payload, 'utf-8');
      }
    } catch (err) {
      console.error('[TalentHub DB] Failed to persist data to disk:', err);
      if (rethrow) throw err;
    }
  }

  // ==========================================
  // USERS
  // ==========================================
  async getUsers(): Promise<User[]> {
    if (this.isMysql) return mysqlRepository.getUsers();
    return this.data.users;
  }

  async getUserById(id: string): Promise<User | undefined> {
    if (this.isMysql) return mysqlRepository.getUserById(id);
    return this.data.users.find((u) => u.id === id);
  }

  async getUserByEmail(email: string): Promise<User | undefined> {
    if (this.isMysql) return mysqlRepository.getUserByEmail(email);
    return this.data.users.find((u) => u.email.toLowerCase() === email.toLowerCase());
  }

  async createUser(user: User): Promise<User> {
    if (this.isMysql) return mysqlRepository.createUser(user);
    this.data.users.push(user);
    this.persistJson();
    return user;
  }

  async updateUser(id: string, updates: Partial<User>): Promise<User | undefined> {
    if (this.isMysql) return mysqlRepository.updateUser(id, updates);
    const idx = this.data.users.findIndex((u) => u.id === id);
    if (idx === -1) return undefined;
    this.data.users[idx] = {
      ...this.data.users[idx],
      ...updates,
      updatedAt: updates.updatedAt || new Date().toISOString(),
    };
    this.persistJson();
    return this.data.users[idx];
  }

  async deleteUser(id: string): Promise<boolean> {
    if (this.isMysql) return mysqlRepository.deleteUser(id);
    const initLen = this.data.users.length;
    this.data.users = this.data.users.filter((u) => u.id !== id);
    if (this.data.users.length !== initLen) {
      this.persistJson();
      return true;
    }
    return false;
  }

  // ==========================================
  // CANDIDATE EDUCATION
  // ==========================================
  async getCandidateEducation(candidateId: string): Promise<CandidateEducation[]> {
    if (this.isMysql) return mysqlRepository.getCandidateEducation(candidateId);
    const user = this.data.users.find((u) => u.id === candidateId);
    if (!user || !Array.isArray(user.education)) return [];
    return user.education.map((e, idx) => ({
      id: e.id || `edu-${candidateId}-${idx + 1}`,
      candidateId,
      institution: e.institution || e.school || '',
      degree: e.degree || '',
      fieldOfStudy: e.fieldOfStudy || undefined,
      startDate: e.startDate || undefined,
      endDate: e.endDate || undefined,
      isCurrent: Boolean(e.isCurrent),
      grade: e.grade || undefined,
      description: e.description || undefined,
      createdAt: e.createdAt || user.createdAt,
      updatedAt: e.updatedAt || user.updatedAt,
    }));
  }

  async getCandidateEducationById(id: string, candidateId: string): Promise<CandidateEducation | undefined> {
    if (this.isMysql) return mysqlRepository.getCandidateEducationById(id, candidateId);
    const list = await this.getCandidateEducation(candidateId);
    return list.find((e) => e.id === id);
  }

  async createCandidateEducation(
    candidateId: string,
    data: {
      institution: string;
      degree: string;
      fieldOfStudy?: string;
      startDate?: string;
      endDate?: string;
      isCurrent?: boolean;
      grade?: string;
      description?: string;
    }
  ): Promise<CandidateEducation> {
    if (this.isMysql) return mysqlRepository.createCandidateEducation(candidateId, data);
    const userIdx = this.data.users.findIndex((u) => u.id === candidateId);
    if (userIdx === -1) throw new Error('Candidate not found.');

    const newId = `edu-${uuidv4().substring(0, 8)}`;
    const now = new Date().toISOString();
    const newRecord: CandidateEducation = {
      id: newId,
      candidateId,
      institution: data.institution,
      degree: data.degree,
      fieldOfStudy: data.fieldOfStudy,
      startDate: data.startDate,
      endDate: data.endDate,
      isCurrent: Boolean(data.isCurrent),
      grade: data.grade,
      description: data.description,
      createdAt: now,
      updatedAt: now,
    };

    if (!Array.isArray(this.data.users[userIdx].education)) {
      this.data.users[userIdx].education = [];
    }

    this.data.users[userIdx].education!.push({
      ...newRecord,
      school: data.institution,
      year: data.startDate && data.endDate ? `${data.startDate} - ${data.endDate}` : (data.endDate || data.startDate || ''),
    });
    this.persistJson();
    return newRecord;
  }

  async updateCandidateEducation(
    id: string,
    candidateId: string,
    updates: Partial<{
      institution: string;
      degree: string;
      fieldOfStudy?: string;
      startDate?: string;
      endDate?: string;
      isCurrent?: boolean;
      grade?: string;
      description?: string;
    }>
  ): Promise<CandidateEducation | undefined> {
    if (this.isMysql) return mysqlRepository.updateCandidateEducation(id, candidateId, updates);
    const userIdx = this.data.users.findIndex((u) => u.id === candidateId);
    if (userIdx === -1 || !Array.isArray(this.data.users[userIdx].education)) return undefined;

    const eduIdx = this.data.users[userIdx].education!.findIndex(
      (e, idx) => (e.id || `edu-${candidateId}-${idx + 1}`) === id
    );
    if (eduIdx === -1) return undefined;

    const current = this.data.users[userIdx].education![eduIdx];
    const now = new Date().toISOString();
    const updatedEdu = {
      ...current,
      id: current.id || id,
      candidateId,
      institution: updates.institution !== undefined ? updates.institution : (current.institution || current.school || ''),
      school: updates.institution !== undefined ? updates.institution : (current.school || current.institution || ''),
      degree: updates.degree !== undefined ? updates.degree : current.degree,
      fieldOfStudy: updates.fieldOfStudy !== undefined ? updates.fieldOfStudy : current.fieldOfStudy,
      startDate: updates.startDate !== undefined ? updates.startDate : current.startDate,
      endDate: updates.endDate !== undefined ? updates.endDate : current.endDate,
      isCurrent: updates.isCurrent !== undefined ? Boolean(updates.isCurrent) : Boolean(current.isCurrent),
      grade: updates.grade !== undefined ? updates.grade : current.grade,
      description: updates.description !== undefined ? updates.description : current.description,
      updatedAt: now,
    };

    this.data.users[userIdx].education![eduIdx] = updatedEdu;
    this.persistJson();

    return {
      id: updatedEdu.id,
      candidateId,
      institution: updatedEdu.institution,
      degree: updatedEdu.degree,
      fieldOfStudy: updatedEdu.fieldOfStudy,
      startDate: updatedEdu.startDate,
      endDate: updatedEdu.endDate,
      isCurrent: updatedEdu.isCurrent,
      grade: updatedEdu.grade,
      description: updatedEdu.description,
      createdAt: updatedEdu.createdAt || current.createdAt,
      updatedAt: updatedEdu.updatedAt,
    };
  }

  async deleteCandidateEducation(id: string, candidateId: string): Promise<boolean> {
    if (this.isMysql) return mysqlRepository.deleteCandidateEducation(id, candidateId);
    const userIdx = this.data.users.findIndex((u) => u.id === candidateId);
    if (userIdx === -1 || !Array.isArray(this.data.users[userIdx].education)) return false;

    const initialLen = this.data.users[userIdx].education!.length;
    this.data.users[userIdx].education = this.data.users[userIdx].education!.filter(
      (e, idx) => (e.id || `edu-${candidateId}-${idx + 1}`) !== id
    );

    if (this.data.users[userIdx].education!.length !== initialLen) {
      this.persistJson();
      return true;
    }
    return false;
  }

  // ==========================================
  // CANDIDATE EXPERIENCE
  // ==========================================
  async getCandidateExperience(candidateId: string): Promise<CandidateExperience[]> {
    if (this.isMysql) return mysqlRepository.getCandidateExperience(candidateId);
    const user = this.data.users.find((u) => u.id === candidateId);
    if (!user || !Array.isArray(user.experience)) return [];
    return user.experience.map((e, idx) => ({
      id: e.id || `exp-${candidateId}-${idx + 1}`,
      candidateId,
      company: e.company || '',
      title: e.title || '',
      employmentType: e.employmentType || undefined,
      location: e.location || undefined,
      startDate: e.startDate || undefined,
      endDate: e.endDate || undefined,
      isCurrent: Boolean(e.isCurrent),
      description: e.description || '',
      createdAt: e.createdAt || user.createdAt,
      updatedAt: e.updatedAt || user.updatedAt,
    }));
  }

  async getCandidateExperienceById(id: string, candidateId: string): Promise<CandidateExperience | undefined> {
    if (this.isMysql) return mysqlRepository.getCandidateExperienceById(id, candidateId);
    const list = await this.getCandidateExperience(candidateId);
    return list.find((e) => e.id === id);
  }

  async createCandidateExperience(
    candidateId: string,
    data: {
      company: string;
      title: string;
      employmentType?: string;
      location?: string;
      startDate?: string;
      endDate?: string;
      isCurrent?: boolean;
      description?: string;
    }
  ): Promise<CandidateExperience> {
    if (this.isMysql) return mysqlRepository.createCandidateExperience(candidateId, data);
    const userIdx = this.data.users.findIndex((u) => u.id === candidateId);
    if (userIdx === -1) throw new Error('Candidate not found.');

    const newId = `exp-${uuidv4().substring(0, 8)}`;
    const now = new Date().toISOString();
    const newRecord: CandidateExperience = {
      id: newId,
      candidateId,
      company: data.company,
      title: data.title,
      employmentType: data.employmentType,
      location: data.location,
      startDate: data.startDate,
      endDate: data.endDate,
      isCurrent: Boolean(data.isCurrent),
      description: data.description,
      createdAt: now,
      updatedAt: now,
    };

    if (!Array.isArray(this.data.users[userIdx].experience)) {
      this.data.users[userIdx].experience = [];
    }

    this.data.users[userIdx].experience!.push({
      ...newRecord,
      period: data.startDate ? (data.isCurrent ? `${data.startDate} - Present` : (data.endDate ? `${data.startDate} - ${data.endDate}` : data.startDate)) : '',
      description: data.description || '',
    });
    this.persistJson();
    return newRecord;
  }

  async updateCandidateExperience(
    id: string,
    candidateId: string,
    updates: Partial<{
      company: string;
      title: string;
      employmentType?: string;
      location?: string;
      startDate?: string;
      endDate?: string;
      isCurrent?: boolean;
      description?: string;
    }>
  ): Promise<CandidateExperience | undefined> {
    if (this.isMysql) return mysqlRepository.updateCandidateExperience(id, candidateId, updates);
    const userIdx = this.data.users.findIndex((u) => u.id === candidateId);
    if (userIdx === -1 || !Array.isArray(this.data.users[userIdx].experience)) return undefined;

    const expIdx = this.data.users[userIdx].experience!.findIndex(
      (e, idx) => (e.id || `exp-${candidateId}-${idx + 1}`) === id
    );
    if (expIdx === -1) return undefined;

    const current = this.data.users[userIdx].experience![expIdx];
    const now = new Date().toISOString();
    const updatedExp = {
      ...current,
      id: current.id || id,
      candidateId,
      company: updates.company !== undefined ? updates.company : current.company,
      title: updates.title !== undefined ? updates.title : current.title,
      employmentType: updates.employmentType !== undefined ? updates.employmentType : current.employmentType,
      location: updates.location !== undefined ? updates.location : current.location,
      startDate: updates.startDate !== undefined ? updates.startDate : current.startDate,
      endDate: updates.endDate !== undefined ? updates.endDate : current.endDate,
      isCurrent: updates.isCurrent !== undefined ? Boolean(updates.isCurrent) : Boolean(current.isCurrent),
      description: updates.description !== undefined ? updates.description : (current.description || ''),
      updatedAt: now,
    };

    this.data.users[userIdx].experience![expIdx] = updatedExp;
    this.persistJson();

    return {
      id: updatedExp.id,
      candidateId,
      company: updatedExp.company,
      title: updatedExp.title,
      employmentType: updatedExp.employmentType,
      location: updatedExp.location,
      startDate: updatedExp.startDate,
      endDate: updatedExp.endDate,
      isCurrent: updatedExp.isCurrent,
      description: updatedExp.description,
      createdAt: updatedExp.createdAt || current.createdAt,
      updatedAt: updatedExp.updatedAt,
    };
  }

  async deleteCandidateExperience(id: string, candidateId: string): Promise<boolean> {
    if (this.isMysql) return mysqlRepository.deleteCandidateExperience(id, candidateId);
    const userIdx = this.data.users.findIndex((u) => u.id === candidateId);
    if (userIdx === -1 || !Array.isArray(this.data.users[userIdx].experience)) return false;

    const initialLen = this.data.users[userIdx].experience!.length;
    this.data.users[userIdx].experience = this.data.users[userIdx].experience!.filter(
      (e, idx) => (e.id || `exp-${candidateId}-${idx + 1}`) !== id
    );

    if (this.data.users[userIdx].experience!.length !== initialLen) {
      this.persistJson();
      return true;
    }
    return false;
  }

  async getRecruiters(paramsOrCompanyId?: string | { search?: string; companyId?: string }): Promise<User[]> {
    const params = typeof paramsOrCompanyId === 'string'
      ? { companyId: paramsOrCompanyId }
      : (paramsOrCompanyId || {});

    if (this.isMysql) return mysqlRepository.getRecruiters(params);

    const allUsers = await this.getUsers();
    let recruiters = allUsers.filter((u) => u.role === 'recruiter');

    if (params.search) {
      const q = params.search.toLowerCase();
      recruiters = recruiters.filter(
        (u) =>
          u.name.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q) ||
          (u.companyName && u.companyName.toLowerCase().includes(q))
      );
    }

    if (params.companyId) {
      recruiters = recruiters.filter((u) => u.companyId === params.companyId);
    }

    return recruiters;
  }
  // ==========================================
  // COMPANIES
  // ==========================================
  async getCompanies(params?: { search?: string; status?: string }): Promise<Company[]> {
    if (this.isMysql) return mysqlRepository.getCompanies(params);
    let companies = this.data.companies;
    if (params?.search) {
      const q = params.search.toLowerCase();
      companies = companies.filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.industry.toLowerCase().includes(q) ||
          c.location.toLowerCase().includes(q)
      );
    }
    if (params?.status && params.status !== 'all') {
      companies = companies.filter((c) => (c.status || 'active') === params.status);
    }
    return companies;
  }

  async getCompanyById(id: string): Promise<Company | undefined> {
    if (this.isMysql) return mysqlRepository.getCompanyById(id);
    return this.data.companies.find((c) => c.id === id);
  }

  async getCompanyByName(name: string): Promise<Company | undefined> {
    if (this.isMysql) return mysqlRepository.getCompanyByName(name);
    const normalized = name.trim().toLowerCase();
    return this.data.companies.find((c) => c.name.trim().toLowerCase() === normalized);
  }

  async createCompany(company: Company): Promise<Company> {
    if (this.isMysql) return mysqlRepository.createCompany(company);
    this.data.companies.push(company);
    this.persistJson();
    return company;
  }

  async registerRecruiterWithCompany(user: User, company: Company): Promise<{ user: User; company: Company }> {
    if (this.isMysql) return mysqlRepository.registerRecruiterWithCompany(user, company);
    const normalized = company.name.trim().toLowerCase();
    const existing = this.data.companies.find((c) => c.name.trim().toLowerCase() === normalized);
    if (existing) {
      const err: any = new Error(
        'A company with this name already exists. To join an existing organization, please have your Company Administrator add your account from Recruiter Management.'
      );
      err.code = 'COMPANY_ALREADY_EXISTS';
      throw err;
    }
    this.data.companies.push(company);
    const recruiterUser: User = {
      ...user,
      role: 'recruiter',
      companyId: company.id,
      companyName: company.name,
      companyRole: 'admin',
    };
    this.data.users.push(recruiterUser);
    this.persistJson();
    return { user: recruiterUser, company };
  }

  async updateCompany(id: string, updates: Partial<Company>): Promise<Company | undefined> {
    if (this.isMysql) return mysqlRepository.updateCompany(id, updates);
    const idx = this.data.companies.findIndex((c) => c.id === id);
    if (idx === -1) return undefined;
    this.data.companies[idx] = {
      ...this.data.companies[idx],
      ...updates,
      updatedAt: updates.updatedAt || new Date().toISOString(),
    };
    this.persistJson();
    return this.data.companies[idx];
  }

  async deleteCompany(id: string): Promise<boolean> {
    if (this.isMysql) return mysqlRepository.deleteCompany(id);
    const initLen = this.data.companies.length;
    this.data.companies = this.data.companies.filter((c) => c.id !== id);
    if (this.data.companies.length !== initLen) {
      this.persistJson();
      return true;
    }
    return false;
  }

  // ==========================================
  // CATEGORIES
  // ==========================================
  async getCategories(includeInactive = false): Promise<JobCategory[]> {
    if (this.isMysql) return mysqlRepository.getCategories(includeInactive);
    let cats = this.data.categories;
    if (!includeInactive) cats = cats.filter((c) => c.isActive !== false);
    return cats;
  }

  async getCategoryById(id: string): Promise<JobCategory | undefined> {
    if (this.isMysql) return mysqlRepository.getCategoryById(id);
    return this.data.categories.find((c) => c.id === id);
  }

  async getCategoryByName(name: string, excludeId?: string): Promise<JobCategory | undefined> {
    if (this.isMysql) return mysqlRepository.getCategoryByName(name, excludeId);
    return this.data.categories.find(
      (c) => c.name.toLowerCase() === name.toLowerCase() && (!excludeId || c.id !== excludeId)
    );
  }

  async getCategoryJobCount(id: string): Promise<number> {
    if (this.isMysql) return mysqlRepository.getCategoryJobCount(id);
    return this.data.jobs.filter((j) => j.categoryId === id).length;
  }

  async createCategory(category: JobCategory): Promise<JobCategory> {
    if (this.isMysql) return mysqlRepository.createCategory(category);
    this.data.categories.push(category);
    this.persistJson();
    return category;
  }

  async updateCategory(id: string, updates: Partial<JobCategory>): Promise<JobCategory | undefined> {
    if (this.isMysql) return mysqlRepository.updateCategory(id, updates);
    const idx = this.data.categories.findIndex((c) => c.id === id);
    if (idx === -1) return undefined;
    this.data.categories[idx] = { ...this.data.categories[idx], ...updates };
    this.persistJson();
    return this.data.categories[idx];
  }

  async deleteCategory(id: string): Promise<boolean> {
    if (this.isMysql) return mysqlRepository.deleteCategory(id);
    const initLen = this.data.categories.length;
    this.data.categories = this.data.categories.filter((c) => c.id !== id);
    if (this.data.categories.length !== initLen) {
      this.persistJson();
      return true;
    }
    return false;
  }

  // ==========================================
  // JOBS
  // ==========================================
  async getJobs(includeDeleted: boolean = false): Promise<Job[]> {
    if (this.isMysql) return mysqlRepository.getJobs(includeDeleted);
    return includeDeleted ? [...this.data.jobs] : this.data.jobs.filter((j) => !j.deletedAt);
  }

  async getJobById(id: string, includeDeleted: boolean = false): Promise<Job | undefined> {
    if (this.isMysql) return mysqlRepository.getJobById(id, includeDeleted);
    return this.data.jobs.find((j) => j.id === id && (includeDeleted || !j.deletedAt));
  }

  async createJob(job: Job): Promise<Job> {
    if (this.isMysql) return mysqlRepository.createJob(job);
    this.data.jobs.unshift(job);
    const cat = this.data.categories.find((c) => c.id === job.categoryId);
    if (cat) cat.jobCount = (cat.jobCount || 0) + 1;
    this.persistJson();
    return job;
  }

  async createJobWithAudit(job: Job, audit: ActivityLog): Promise<Job> {
    if (this.isMysql) return mysqlRepository.createJobWithAudit(job, audit);

    if (!audit || !audit.id || !audit.companyId || !audit.action) {
      throw new Error('Invalid audit log: required fields missing.');
    }

    // In-memory transactional rollback safety
    const backupJobs = [...this.data.jobs];
    const backupCategories = this.data.categories.map((c) => ({ ...c }));
    const backupAudit = [...(this.data.activityLogs || [])];

    try {
      this.data.jobs.unshift(job);
      const cat = this.data.categories.find((c) => c.id === job.categoryId);
      if (cat) cat.jobCount = (cat.jobCount || 0) + 1;

      if (!Array.isArray(this.data.activityLogs)) this.data.activityLogs = [];
      this.data.activityLogs.unshift(audit);

      this.persistJson(true);
      return job;
    } catch (err) {
      this.data.jobs = backupJobs;
      this.data.categories = backupCategories;
      this.data.activityLogs = backupAudit;
      throw err;
    }
  }

  async updateJob(id: string, updates: Partial<Job>): Promise<Job | undefined> {
    return this.updateJobWithAudit(id, updates, null);
  }

  async updateJobWithAudit(id: string, updates: Partial<Job>, audit: ActivityLog | null): Promise<Job | undefined> {
    if (this.isMysql) return mysqlRepository.updateJobWithAudit(id, updates, audit);

    const idx = this.data.jobs.findIndex((j) => j.id === id && !j.deletedAt);
    if (idx === -1) return undefined;

    if (audit && (!audit.id || !audit.companyId || !audit.action)) {
      throw new Error('Invalid audit log: required fields missing.');
    }

    const backupJob = { ...this.data.jobs[idx] };
    const backupAudit = [...(this.data.activityLogs || [])];

    try {
      this.data.jobs[idx] = {
        ...this.data.jobs[idx],
        ...updates,
        updatedAt: new Date().toISOString(),
      };

      if (audit) {
        if (!Array.isArray(this.data.activityLogs)) this.data.activityLogs = [];
        this.data.activityLogs.unshift(audit);
      }

      this.persistJson(true);
      return this.data.jobs[idx];
    } catch (err) {
      this.data.jobs[idx] = backupJob;
      this.data.activityLogs = backupAudit;
      throw err;
    }
  }

  async deleteJob(id: string, deletedBy?: string): Promise<boolean> {
    if (this.isMysql) return mysqlRepository.deleteJob(id, deletedBy);
    const job = this.data.jobs.find((j) => j.id === id && !j.deletedAt);
    if (!job) return false;
    job.deletedAt = new Date().toISOString();
    job.deletedBy = deletedBy || 'system';
    const cat = this.data.categories.find((c) => c.id === job.categoryId);
    if (cat && cat.jobCount > 0) cat.jobCount -= 1;
    this.persistJson();
    return true;
  }

  async deleteJobWithAudit(id: string, deletedBy: string, audit: ActivityLog): Promise<boolean> {
    if (this.isMysql) return mysqlRepository.deleteJobWithAudit(id, deletedBy, audit);

    const job = this.data.jobs.find((j) => j.id === id && !j.deletedAt);
    if (!job) return false;

    if (!audit || !audit.id || !audit.companyId || !audit.action) {
      throw new Error('Invalid audit log: required fields missing.');
    }

    const prevDeletedAt = job.deletedAt;
    const prevDeletedBy = job.deletedBy;
    const cat = this.data.categories.find((c) => c.id === job.categoryId);
    const prevCatCount = cat ? cat.jobCount : 0;
    const backupAudit = [...(this.data.activityLogs || [])];

    try {
      job.deletedAt = new Date().toISOString();
      job.deletedBy = deletedBy;
      if (cat && cat.jobCount > 0) cat.jobCount -= 1;

      if (!Array.isArray(this.data.activityLogs)) this.data.activityLogs = [];
      this.data.activityLogs.unshift(audit);

      this.persistJson(true);
      return true;
    } catch (err) {
      job.deletedAt = prevDeletedAt;
      job.deletedBy = prevDeletedBy;
      if (cat) cat.jobCount = prevCatCount;
      this.data.activityLogs = backupAudit;
      throw err;
    }
  }

  // ==========================================
  // ACTIVITY LOGS
  // ==========================================
  async createActivityLog(audit: ActivityLog): Promise<ActivityLog> {
    if (this.isMysql) return mysqlRepository.createActivityLog(audit);
    if (!Array.isArray(this.data.activityLogs)) this.data.activityLogs = [];
    this.data.activityLogs.unshift(audit);
    this.persistJson();
    return audit;
  }

  async getActivityLogs(filters?: ActivityLogFilter): Promise<{ logs: ActivityLog[]; total: number }> {
    if (this.isMysql) return mysqlRepository.getActivityLogs(filters);

    let logs = [...(this.data.activityLogs || [])];

    if (filters?.companyId) {
      logs = logs.filter((l) => l.companyId === filters.companyId);
    }
    if (filters?.action && filters.action !== 'all') {
      logs = logs.filter((l) => l.action.toUpperCase() === filters.action?.toUpperCase());
    }
    if (filters?.module && filters.module !== 'all') {
      logs = logs.filter((l) => l.module.toLowerCase() === filters.module?.toLowerCase());
    }
    if (filters?.actorUserId) {
      logs = logs.filter((l) => l.actorUserId === filters.actorUserId);
    }
    if (filters?.actor) {
      const q = filters.actor.toLowerCase();
      logs = logs.filter((l) => l.actorName.toLowerCase().includes(q) || l.actorUserId.toLowerCase() === q);
    }
    if (filters?.startDate) {
      const start = new Date(filters.startDate).getTime();
      logs = logs.filter((l) => new Date(l.createdAt).getTime() >= start);
    }
    if (filters?.endDate) {
      const end = new Date(filters.endDate).getTime();
      logs = logs.filter((l) => new Date(l.createdAt).getTime() <= end);
    }

    logs.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const total = logs.length;
    const page = Math.max(1, filters?.page || 1);
    const limit = Math.max(1, Math.min(100, filters?.limit || 20));
    const offset = (page - 1) * limit;

    return {
      logs: logs.slice(offset, offset + limit),
      total,
    };
  }

  async incrementJobViews(id: string): Promise<void> {
    if (this.isMysql) {
      await mysqlRepository.incrementJobViews(id);
      return;
    }
    const job = this.data.jobs.find((j) => j.id === id);
    if (job) {
      job.viewsCount = (job.viewsCount || 0) + 1;
      this.persistJson();
    }
  }

  async getJobsByCompanyId(companyId: string): Promise<Job[]> {
    const allJobs = await this.getJobs();
    return allJobs.filter((j) => j.companyId === companyId);
  }

  async getJobsByRecruiterId(recruiterId: string): Promise<Job[]> {
    const allJobs = await this.getJobs();
    return allJobs.filter((j) => j.recruiterId === recruiterId);
  }
  // ==========================================
  // APPLICATIONS
  // ==========================================
  async getApplications(): Promise<Application[]> {
    if (this.isMysql) return mysqlRepository.getApplications();
    return this.data.applications;
  }

  async getApplicationById(id: string): Promise<Application | undefined> {
    if (this.isMysql) return mysqlRepository.getApplicationById(id);
    return this.data.applications.find((a) => a.id === id);
  }

  async getApplicationsByCandidateId(candidateId: string): Promise<Application[]> {
    if (this.isMysql) return mysqlRepository.getApplicationsByCandidateId(candidateId);
    return this.data.applications.filter((a) => a.candidateId === candidateId);
  }

  async getApplicationsByJobId(jobId: string): Promise<Application[]> {
    if (this.isMysql) return mysqlRepository.getApplicationsByJobId(jobId);
    return this.data.applications.filter((a) => a.jobId === jobId);
  }

  async getApplicationsByCompanyId(companyId: string): Promise<Application[]> {
    const allApps = await this.getApplications();
    return allApps.filter((a) => a.companyId === companyId);
  }

  async createApplication(app: Application): Promise<Application> {
    if (this.isMysql) return mysqlRepository.createApplication(app);
    this.data.applications.unshift(app);
    const job = this.data.jobs.find((j) => j.id === app.jobId);
    if (job) {
      job.applicantsCount = (job.applicantsCount || 0) + 1;
    }
    this.persistJson();
    return app;
  }

  async updateApplication(
    id: string,
    updates: Partial<Application>,
    stageAudit?: any
  ): Promise<Application | undefined> {
    if (this.isMysql) return mysqlRepository.updateApplication(id, updates, stageAudit);
    const idx = this.data.applications.findIndex((a) => a.id === id);
    if (idx === -1) return undefined;
    this.data.applications[idx] = {
      ...this.data.applications[idx],
      ...updates,
      updatedAt: new Date().toISOString(),
    };
    this.persistJson();
    return this.data.applications[idx];
  }

  async deleteApplication(id: string): Promise<boolean> {
    if (this.isMysql) {
      return false;
    }
    const initLen = this.data.applications.length;
    this.data.applications = this.data.applications.filter((a) => a.id !== id);
    if (this.data.applications.length !== initLen) {
      this.persistJson();
      return true;
    }
    return false;
  }

  // ==========================================
  // APPLICATION AUDIT TRAIL / STATUS HISTORY
  // ==========================================
  async getApplicationStageHistory(applicationId: string): Promise<any[]> {
    if (this.isMysql) return mysqlRepository.getApplicationStageHistory(applicationId);
    const history = this.data.applicationStageHistory || [];
    const appHistory = history.filter((h) => h.applicationId === applicationId);
    if (appHistory.length > 0) return appHistory;
    const app = this.data.applications.find((a) => a.id === applicationId);
    return app?.timeline || [];
  }

  async getApplicationHistory(applicationId: string): Promise<ApplicationStatusHistory[]> {
    if (this.isMysql) {
      const rows = await mysqlRepository.getApplicationStageHistory(applicationId);
      return rows.map((r: any) => ({
        id: r.id,
        applicationId: r.applicationId || r.application_id,
        previousStatus: r.fromStage || r.from_stage || 'None',
        newStatus: r.toStage || r.to_stage,
        changedBy: r.changedByUserId || r.changed_by_user_id,
        changedByName: r.changedByName || r.changed_by_name,
        timestamp: r.createdAt || r.created_at || new Date().toISOString(),
        comments: r.comment,
        reason: r.reason || r.comment,
        isAdminOverride: Boolean(r.isAdminOverride || r.is_admin_override),
        interviewType: r.interviewType || r.interview_type,
        interviewDate: r.interviewDate || r.interview_date,
      }));
    }
    if (!Array.isArray(this.data.applicationStageHistory)) {
      this.data.applicationStageHistory = [];
    }
    return this.data.applicationStageHistory.filter((h) => h.applicationId === applicationId);
  }

  async createApplicationHistory(entry: ApplicationStatusHistory): Promise<ApplicationStatusHistory> {
    if (this.isMysql) {
      // Avoid duplicate MySQL audit inserts because the repository already records initial applications and stage transitions
      return entry;
    }
    if (!Array.isArray(this.data.applicationStageHistory)) {
      this.data.applicationStageHistory = [];
    }
    this.data.applicationStageHistory.push(entry);
    this.persistJson();
    return entry;
  }
  // ==========================================
  // REPORTED JOBS
  // ==========================================
  async getReportedJobs(): Promise<ReportedJob[]> {
    if (this.isMysql) return mysqlRepository.getReportedJobs();
    return this.data.reportedJobs;
  }

  async createReportedJob(rep: ReportedJob): Promise<ReportedJob> {
    if (this.isMysql) return mysqlRepository.createReportedJob(rep);
    this.data.reportedJobs.unshift(rep);
    this.persistJson();
    return rep;
  }

  async updateReportedJob(id: string, status: 'pending' | 'resolved' | 'dismissed'): Promise<ReportedJob | undefined> {
    if (this.isMysql) return mysqlRepository.updateReportedJob(id, status);
    const idx = this.data.reportedJobs.findIndex((r) => r.id === id);
    if (idx === -1) return undefined;
    this.data.reportedJobs[idx].status = status;
    this.persistJson();
    return this.data.reportedJobs[idx];
  }

  async updateReportedJobWithAction(
    id: string,
    payload: {
      status: 'resolved' | 'dismissed';
      adminAction: string;
      adminReason: string;
      reviewedByUserId: string;
      reviewedByName: string;
    }
  ): Promise<ReportedJob | undefined> {
    if (this.isMysql) return mysqlRepository.updateReportedJobWithAction(id, payload);
    const idx = this.data.reportedJobs.findIndex((r) => r.id === id);
    if (idx === -1) return undefined;
    const rep = this.data.reportedJobs[idx];
    rep.status = payload.status;
    rep.adminAction = payload.adminAction as ReportedJob['adminAction'];
    rep.adminReason = payload.adminReason;
    rep.reviewedByUserId = payload.reviewedByUserId;
    rep.reviewedByName = payload.reviewedByName;
    rep.reviewedAt = new Date().toISOString();
    // Update job status
    const jobIdx = this.data.jobs.findIndex((j) => j.id === rep.jobId);
    if (jobIdx !== -1) {
      if (payload.adminAction === 'deactivate_job') {
        this.data.jobs[jobIdx].status = 'closed';
      } else if (payload.adminAction === 'restore_job') {
        this.data.jobs[jobIdx].status = 'active';
      }
    }
    this.persistJson();
    return this.data.reportedJobs[idx];
  }

  async getReportedJobsFiltered(params?: { status?: string; search?: string }): Promise<ReportedJob[]> {
    if (this.isMysql) return mysqlRepository.getReportedJobsFiltered(params);
    let reports = this.data.reportedJobs;
    if (params?.status && params.status !== 'all') {
      reports = reports.filter((r) => r.status === params.status);
    }
    if (params?.search) {
      const q = params.search.toLowerCase();
      reports = reports.filter(
        (r) =>
          r.jobTitle.toLowerCase().includes(q) ||
          r.companyName.toLowerCase().includes(q) ||
          r.reportedByName.toLowerCase().includes(q)
      );
    }
    return reports;
  }



  // ==========================================
  // JOB ALERTS
  // ==========================================
  async getJobAlerts(userId?: string): Promise<JobAlert[]> {
    if (this.isMysql) return mysqlRepository.getJobAlerts(userId);
    if (userId) {
      return this.data.jobAlerts.filter((a) => a.userId === userId);
    }
    return this.data.jobAlerts;
  }

  async createJobAlert(alert: JobAlert): Promise<JobAlert> {
    if (this.isMysql) return mysqlRepository.createJobAlert(alert);
    this.data.jobAlerts.unshift(alert);
    this.persistJson();
    return alert;
  }

  async updateJobAlert(id: string, updatesOrUserId: string | Partial<JobAlert>, maybeUpdates?: Partial<JobAlert>): Promise<JobAlert | undefined> {
    const userId = typeof updatesOrUserId === 'string' ? updatesOrUserId : undefined;
    const updates = typeof updatesOrUserId === 'string' ? maybeUpdates || {} : updatesOrUserId;

    if (this.isMysql) {
      if (userId) return mysqlRepository.updateJobAlert(id, userId, updates);
      return mysqlRepository.updateJobAlert(id, updates as any, updates);
    }
    const idx = this.data.jobAlerts.findIndex((a) => a.id === id && (!userId || a.userId === userId));
    if (idx === -1) return undefined;
    this.data.jobAlerts[idx] = { ...this.data.jobAlerts[idx], ...updates };
    this.persistJson();
    return this.data.jobAlerts[idx];
  }

  async deleteJobAlert(id: string, userId?: string): Promise<boolean> {
    if (this.isMysql) return mysqlRepository.deleteJobAlert(id, userId || '');
    const initLen = this.data.jobAlerts.length;
    this.data.jobAlerts = this.data.jobAlerts.filter((a) => !(a.id === id && (!userId || a.userId === userId)));
    if (this.data.jobAlerts.length !== initLen) {
      this.persistJson();
      return true;
    }
    return false;
  }

  // ==========================================
  // PASSWORD RESET TOKENS
  // ==========================================
  async createPasswordResetToken(token: PasswordResetToken): Promise<PasswordResetToken> {
    if (this.isMysql) return mysqlRepository.createPasswordResetToken(token);
    this.data.passwordResetTokens = this.data.passwordResetTokens || [];
    this.data.passwordResetTokens.push(token);
    this.persistJson();
    return token;
  }

  async getPasswordResetTokenByHash(tokenHash: string): Promise<PasswordResetToken | undefined> {
    if (this.isMysql) return mysqlRepository.getPasswordResetTokenByHash(tokenHash);
    this.data.passwordResetTokens = this.data.passwordResetTokens || [];
    return this.data.passwordResetTokens
      .filter((t) => t.tokenHash === tokenHash)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0];
  }

  async markPasswordResetTokenUsed(id: string): Promise<void> {
    if (this.isMysql) return mysqlRepository.markPasswordResetTokenUsed(id);
    this.data.passwordResetTokens = this.data.passwordResetTokens || [];
    const target = this.data.passwordResetTokens.find((t) => t.id === id);
    if (target) {
      target.usedAt = new Date().toISOString();
      this.persistJson();
    }
  }

  async invalidateUserResetTokens(userId: string): Promise<void> {
    if (this.isMysql) return mysqlRepository.invalidateUserResetTokens(userId);
    this.data.passwordResetTokens = this.data.passwordResetTokens || [];
    let changed = false;
    this.data.passwordResetTokens.forEach((t) => {
      if (t.userId === userId && !t.usedAt) {
        t.usedAt = new Date().toISOString();
        changed = true;
      }
    });
    if (changed) this.persistJson();
  }

  // ==========================================
  // EMAIL OTP VERIFICATIONS
  // ==========================================
  async createOtpVerification(record: EmailOtpVerification): Promise<EmailOtpVerification> {
    if (this.isMysql) return mysqlRepository.createOtpVerification(record);
    this.data.emailOtpVerifications = this.data.emailOtpVerifications || [];
    this.data.emailOtpVerifications.push(record);
    this.persistJson();
    return record;
  }

  async getLatestOtpForUser(userId: string, purpose: OtpPurpose): Promise<EmailOtpVerification | undefined> {
    if (this.isMysql) return mysqlRepository.getLatestOtpForUser(userId, purpose);
    this.data.emailOtpVerifications = this.data.emailOtpVerifications || [];
    return this.data.emailOtpVerifications
      .filter((o) => o.userId === userId && o.purpose === purpose && !o.usedAt)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0];
  }

  async getOtpByTokenHash(tokenHash: string, purpose?: OtpPurpose): Promise<EmailOtpVerification | undefined> {
    if (this.isMysql) return mysqlRepository.getOtpByTokenHash(tokenHash, purpose);
    this.data.emailOtpVerifications = this.data.emailOtpVerifications || [];
    return this.data.emailOtpVerifications
      .filter((o) => o.tokenHash === tokenHash && (!purpose || o.purpose === purpose))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0];
  }

  async incrementOtpAttempts(id: string): Promise<void> {
    if (this.isMysql) return mysqlRepository.incrementOtpAttempts(id);
    this.data.emailOtpVerifications = this.data.emailOtpVerifications || [];
    const target = this.data.emailOtpVerifications.find((o) => o.id === id);
    if (target) {
      target.attempts = (target.attempts || 0) + 1;
      this.persistJson();
    }
  }

  async markOtpVerified(id: string): Promise<void> {
    if (this.isMysql) return mysqlRepository.markOtpVerified(id);
    this.data.emailOtpVerifications = this.data.emailOtpVerifications || [];
    const target = this.data.emailOtpVerifications.find((o) => o.id === id);
    if (target) {
      target.verifiedAt = new Date().toISOString();
      this.persistJson();
    }
  }

  async markOtpUsed(id: string): Promise<void> {
    if (this.isMysql) return mysqlRepository.markOtpUsed(id);
    this.data.emailOtpVerifications = this.data.emailOtpVerifications || [];
    const target = this.data.emailOtpVerifications.find((o) => o.id === id);
    if (target) {
      target.usedAt = new Date().toISOString();
      this.persistJson();
    }
  }

  async invalidateUserOtps(userId: string, purpose: OtpPurpose): Promise<void> {
    if (this.isMysql) return mysqlRepository.invalidateUserOtps(userId, purpose);
    this.data.emailOtpVerifications = this.data.emailOtpVerifications || [];
    let changed = false;
    this.data.emailOtpVerifications.forEach((o) => {
      if (o.userId === userId && o.purpose === purpose && !o.usedAt) {
        o.usedAt = new Date().toISOString();
        changed = true;
      }
    });
    if (changed) this.persistJson();
  }

  // ==========================================
  // JOB ALERT NOTIFICATIONS (OUTBOX)
  // ==========================================
  async getJobAlertNotificationByJobAndCandidate(jobId: string, candidateId: string): Promise<JobAlertNotification | undefined> {
    if (this.isMysql) return mysqlRepository.getJobAlertNotificationByJobAndCandidate(jobId, candidateId);
    this.data.jobAlertNotifications = this.data.jobAlertNotifications || [];
    return this.data.jobAlertNotifications.find((n) => n.jobId === jobId && n.candidateId === candidateId);
  }

  async createJobAlertNotification(notification: JobAlertNotification): Promise<JobAlertNotification> {
    if (this.isMysql) return mysqlRepository.createJobAlertNotification(notification);
    this.data.jobAlertNotifications = this.data.jobAlertNotifications || [];
    const exists = this.data.jobAlertNotifications.some(
      (n) => n.jobId === notification.jobId && n.candidateId === notification.candidateId
    );
    if (!exists) {
      this.data.jobAlertNotifications.push(notification);
      this.persistJson();
    }
    return notification;
  }

  async updateJobAlertNotificationStatus(
    id: string,
    status: 'pending' | 'sent' | 'failed',
    attempts: number,
    lastError?: string | null
  ): Promise<void> {
    if (this.isMysql) return mysqlRepository.updateJobAlertNotificationStatus(id, status, attempts, lastError);
    this.data.jobAlertNotifications = this.data.jobAlertNotifications || [];
    const target = this.data.jobAlertNotifications.find((n) => n.id === id);
    if (target) {
      target.status = status;
      target.attempts = attempts;
      target.lastError = lastError || null;
      if (status === 'sent') {
        target.sentAt = new Date().toISOString();
      }
      this.persistJson();
    }
  }

  // ==========================================
  // REVOKED TOKENS (LOGOUT INVALIDATION)
  // ==========================================
  async revokeToken(token: RevokedToken): Promise<RevokedToken> {
    if (this.isMysql) return mysqlRepository.revokeToken(token);
    this.data.revokedTokens = this.data.revokedTokens || [];
    this.data.revokedTokens.push(token);
    this.persistJson();
    return token;
  }

  async isTokenRevoked(tokenJti: string): Promise<boolean> {
    if (this.isMysql) return mysqlRepository.isTokenRevoked(tokenJti);
    this.data.revokedTokens = this.data.revokedTokens || [];
    const now = Date.now();
    return this.data.revokedTokens.some(
      (t) => t.tokenJti === tokenJti && new Date(t.expiresAt).getTime() > now
    );
  }

  resetToSeed(): void {
    this.seedJson();
  }

  // ==========================================
  // RESUME DOCUMENTS (Blob Storage support)
  // ==========================================
  async getCurrentResume(candidateId: string): Promise<ResumeDocument | undefined> {
    if (this.isMysql) return mysqlRepository.getCurrentResume(candidateId);
    this.data.resumeDocuments = this.data.resumeDocuments || [];
    return this.data.resumeDocuments.find(
      (r) => r.candidateId === candidateId && r.isCurrent && r.uploadStatus === 'uploaded'
    );
  }

  async getResumeHistory(candidateId: string): Promise<ResumeDocument[]> {
    if (this.isMysql) return mysqlRepository.getResumeHistory(candidateId);
    this.data.resumeDocuments = this.data.resumeDocuments || [];
    return this.data.resumeDocuments
      .filter((r) => r.candidateId === candidateId && r.uploadStatus !== 'failed')
      .sort((a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime());
  }

  async getResumeDocById(id: string): Promise<ResumeDocument | undefined> {
    if (this.isMysql) return mysqlRepository.getResumeDocById(id);
    this.data.resumeDocuments = this.data.resumeDocuments || [];
    return this.data.resumeDocuments.find((r) => r.id === id);
  }

  async createResumeDocument(doc: ResumeDocument): Promise<ResumeDocument> {
    if (this.isMysql) return mysqlRepository.createResumeDocument(doc);
    this.data.resumeDocuments = this.data.resumeDocuments || [];
    this.data.resumeDocuments.forEach((r) => {
      if (r.candidateId === doc.candidateId && r.isCurrent) {
        r.isCurrent = false;
      }
    });
    const newDoc: ResumeDocument = { ...doc, isCurrent: true };
    this.data.resumeDocuments.push(newDoc);
    const user = this.data.users.find((u) => u.id === doc.candidateId);
    if (user && doc.uploadStatus === 'uploaded') {
      user.resumeUrl = `blob://${doc.containerName || 'talenthub-resumes'}/${doc.blobName}`;
      user.resumeOriginalName = doc.originalFilename;
    }
    this.persistJson();
    return newDoc;
  }

  async markResumeDeleted(id: string, candidateId?: string): Promise<void> {
    if (this.isMysql) return mysqlRepository.markResumeDeleted(id);
    this.data.resumeDocuments = this.data.resumeDocuments || [];
    const doc = this.data.resumeDocuments.find((r) => r.id === id && (!candidateId || r.candidateId === candidateId));
    if (doc) {
      doc.uploadStatus = 'deleted';
      doc.isCurrent = false;
      const user = this.data.users.find((u) => u.id === (candidateId || doc.candidateId));
      if (user) {
        user.resumeUrl = undefined;
        user.resumeOriginalName = undefined;
      }
      this.persistJson();
    }
  }

  async updateResumeExtraction(
    docId: string,
    status: ExtractionStatus,
    extractedData?: ExtractedCandidateProfile,
    error?: string
  ): Promise<void> {
    if (this.isMysql) {
      return mysqlRepository.updateResumeExtraction(docId, status, extractedData, error);
    }
    this.data.resumeDocuments = this.data.resumeDocuments || [];
    const doc = this.data.resumeDocuments.find((d) => d.id === docId);
    if (doc) {
      doc.extractionStatus = status;
      if (extractedData) doc.extractedData = extractedData;
      if (error !== undefined) doc.extractionError = error;
      this.persistJson();
    }
  }

  async updateResumeExtractedData(
    docId: string,
    extractedData: ExtractedCandidateProfile
  ): Promise<void> {
    if (this.isMysql) {
      return mysqlRepository.updateResumeExtractedData(docId, extractedData);
    }
    this.data.resumeDocuments = this.data.resumeDocuments || [];
    const doc = this.data.resumeDocuments.find((d) => d.id === docId);
    if (doc) {
      doc.extractedData = extractedData;
      this.persistJson();
    }
  }

  async verifyResumeExtraction(
    docId: string,
    candidateId: string,
    recruiterId: string,
    recruiterName: string,
    verifiedData: ExtractedCandidateProfile,
    overwriteProfile: boolean = true
  ): Promise<void> {
    if (this.isMysql) {
      return mysqlRepository.verifyResumeExtraction(
        docId,
        candidateId,
        recruiterId,
        recruiterName,
        verifiedData,
        overwriteProfile
      );
    }
    const now = new Date().toISOString();
    this.data.resumeDocuments = this.data.resumeDocuments || [];
    const doc = this.data.resumeDocuments.find((d) => d.id === docId);
    if (doc) {
      doc.isVerified = true;
      doc.verifiedById = recruiterId;
      doc.verifiedByName = recruiterName;
      doc.verifiedAt = now;
      doc.extractedData = verifiedData;
    }

    const uIdx = this.data.users.findIndex((u) => u.id === candidateId);
    if (uIdx !== -1) {
      this.data.users[uIdx].isProfileVerified = true;
      this.data.users[uIdx].verifiedById = recruiterId;
      this.data.users[uIdx].verifiedByName = recruiterName;
      this.data.users[uIdx].verifiedAt = now;
      this.data.users[uIdx].extractedProfile = verifiedData;

      if (overwriteProfile) {
        if (verifiedData.skills?.length) {
          this.data.users[uIdx].skills = verifiedData.skills;
        }
        if (verifiedData.summary) {
          this.data.users[uIdx].bio = verifiedData.summary;
        }
        if (verifiedData.phone) {
          this.data.users[uIdx].phone = verifiedData.phone;
        }
        if (verifiedData.location) {
          this.data.users[uIdx].location = verifiedData.location;
        }
        if (verifiedData.experience?.length) {
          this.data.users[uIdx].experience = verifiedData.experience.map((e) => ({
            title: e.title,
            company: e.company,
            period: e.duration,
            description: e.description || '',
          }));
          this.data.users[uIdx].title = verifiedData.experience[0].title;
        }
        if (verifiedData.education?.length) {
          this.data.users[uIdx].education = verifiedData.education.map((e) => ({
            degree: e.degree,
            school: e.institution,
            year: e.year,
          }));
        }
        if (verifiedData.certifications) {
          this.data.users[uIdx].certifications = verifiedData.certifications;
        }
      }
    }
    this.persistJson();
  }
}

export const db = new DatabaseManager();
export default db;
