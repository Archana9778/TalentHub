import { Request, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { db } from '../database/db';
import { AuthRequest } from '../middleware/auth';
import { Job, ReportedJob, ActivityLog } from '../types';
import { dispatchJobAlertsForPublishedJob } from '../services/jobAlertService';

function sanitizeJobForAudit(job: Job): Record<string, any> {
  const { applicantsCount, viewsCount, deletedAt, deletedBy, ...clean } = job;
  return clean;
}

export const getAllJobs = async (req: Request, res: Response): Promise<void> => {
  try {
    let jobs = await db.getJobs();
    jobs = jobs.filter((j) => !j.deletedAt);

    const {
      search,
      category,
      location,
      workplaceType,
      jobType,
      experienceLevel,
      minSalary,
      maxSalary,
      status,
      featuredOnly,
      skills,
      companyId,
      recruiterId,
    } = req.query;

    // Status filter (defaults to active unless specified)
    if (status) {
      jobs = jobs.filter((j) => j.status === status);
    } else {
      jobs = jobs.filter((j) => j.status === 'active');
    }

    // Company filter
    if (companyId && typeof companyId === 'string' && companyId !== 'all') {
      jobs = jobs.filter((j) => j.companyId === companyId);
    }

    // Recruiter filter
    if (recruiterId && typeof recruiterId === 'string' && recruiterId !== 'all') {
      jobs = jobs.filter((j) => j.recruiterId === recruiterId);
    }

    // Safe match helpers
    const matchStr = (val: unknown, q: string): boolean =>
      typeof val === 'string' && val.toLowerCase().includes(q);

    const matchArr = (arr: unknown, q: string): boolean =>
      Array.isArray(arr) &&
      (arr as unknown[]).some((el) => matchStr(el, q));

    // Keyword search over title, description, skills, company name, location, requirements, benefits
    if (search && typeof search === 'string') {
      const q = search.toLowerCase().trim();
      if (q.length > 0) {
        jobs = jobs.filter(
          (j) =>
            matchStr(j.title, q) ||
            matchStr(j.companyName, q) ||
            matchStr(j.description, q) ||
            matchStr(j.categoryName, q) ||
            matchStr(j.location, q) ||
            matchArr(j.skills, q) ||
            matchArr(j.requirements, q) ||
            matchArr(j.benefits, q)
        );
      }
    }

    // Category
    if (category && typeof category === 'string' && category !== 'all') {
      jobs = jobs.filter(
        (j) => j.categoryId === category || matchStr(j.categoryName, category.toLowerCase())
      );
    }

    // Location
    if (location && typeof location === 'string') {
      const loc = location.toLowerCase().trim();
      jobs = jobs.filter((j) => matchStr(j.location, loc));
    }

    // Workplace type (Remote, On-site, Hybrid)
    if (workplaceType && typeof workplaceType === 'string' && workplaceType !== 'all') {
      jobs = jobs.filter((j) => matchStr(j.workplaceType, workplaceType.toLowerCase()));
    }

    // Job type (Full-time, Part-time, Contract, Internship)
    if (jobType && typeof jobType === 'string' && jobType !== 'all') {
      jobs = jobs.filter((j) => matchStr(j.jobType, jobType.toLowerCase()));
    }

    // Experience level
    if (experienceLevel && typeof experienceLevel === 'string' && experienceLevel !== 'all') {
      jobs = jobs.filter((j) => matchStr(j.experienceLevel, experienceLevel.toLowerCase()));
    }

    // Salary range
    if (minSalary) {
      const min = Number(minSalary);
      if (!isNaN(min)) jobs = jobs.filter((j) => j.salaryMax >= min);
    }
    if (maxSalary) {
      const max = Number(maxSalary);
      if (!isNaN(max)) jobs = jobs.filter((j) => j.salaryMin <= max);
    }

    // Featured only
    if (featuredOnly === 'true') {
      jobs = jobs.filter((j) => j.isFeatured);
    }

    // Skills filter (comma-separated list; matches when job contains ANY selected skill)
    if (skills && typeof skills === 'string') {
      const skillList = skills
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      if (skillList.length > 0) {
        jobs = jobs.filter((j) =>
          skillList.some((sk) => matchArr(j.skills, sk))
        );
      }
    }

    res.json({ total: jobs.length, jobs });
  } catch (err: any) {
    console.error('[jobController] getAllJobs error:', err);
    res.status(500).json({ message: 'Error retrieving jobs', error: err.message });
  }
};

export const getJobById = async (req: Request, res: Response): Promise<void> => {
  try {
    const id = req.params.id as string;
    const job = await db.getJobById(id);

    if (!job || job.deletedAt) {
      res.status(404).json({ message: 'Job not found.' });
      return;
    }

    // Increment views
    await db.incrementJobViews(id);

    const company = await db.getCompanyById(job.companyId);
    const recruiter = await db.getUserById(job.recruiterId);

    res.json({
      job,
      company,
      recruiter: recruiter
        ? {
            id: recruiter.id,
            name: recruiter.name,
            email: recruiter.email,
            title: recruiter.title || recruiter.designation,
            phone: recruiter.phone || recruiter.contactNumber,
          }
        : null,
    });
  } catch (err: any) {
    console.error('[jobController] getJobById error:', err);
    res.status(500).json({ message: 'Error retrieving job details', error: err.message });
  }
};

export const createJob = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ message: 'Unauthorized' });
      return;
    }

    const {
      title,
      companyId: rawCompanyId,
      categoryId,
      categoryName,
      location,
      workplaceType,
      jobType,
      experienceLevel,
      salaryMin,
      salaryMax,
      salaryCurrency,
      description,
      requirements,
      skills,
      benefits,
      isFeatured,
      expiresAt,
      assignedRecruiterId,
    } = req.body;

    if (!title || !description || !location) {
      res.status(400).json({ message: 'Title, description, and location are required.' });
      return;
    }

    // Determine target company:
    // If caller is recruiter, target company is strictly caller's company!
    let resolvedCompanyId = req.user.companyId;
    if (req.user.role === 'admin' && rawCompanyId) {
      resolvedCompanyId = rawCompanyId;
    }

    if (!resolvedCompanyId) {
      res.status(400).json({ message: 'Company must be associated with the job posting.' });
      return;
    }

    const company = await db.getCompanyById(resolvedCompanyId);
    if (!company) {
      res.status(404).json({ message: 'Associated company profile does not exist.' });
      return;
    }

    // Determine assigned recruiter:
    let targetRecruiter = req.user;
    if (assignedRecruiterId && assignedRecruiterId !== req.user.id) {
      // Only company admin or platform admin can assign to another recruiter initially
      if (req.user.role === 'recruiter' && req.user.companyRole !== 'admin') {
        res.status(403).json({
          message: 'Only company administrators can assign jobs to other recruiters.',
        });
        return;
      }
      const foundRecruiter = await db.getUserById(assignedRecruiterId);
      if (!foundRecruiter || foundRecruiter.role !== 'recruiter') {
        res.status(400).json({ message: 'Selected assigned recruiter does not exist.' });
        return;
      }
      if (foundRecruiter.status !== 'active') {
        res.status(400).json({ message: 'Cannot assign job to an inactive recruiter.' });
        return;
      }
      if (foundRecruiter.companyId !== resolvedCompanyId) {
        res.status(400).json({
          message: 'Assigned recruiter must belong to the same company.',
        });
        return;
      }
      targetRecruiter = foundRecruiter;
    }

    const category = categoryId ? await db.getCategoryById(categoryId) : undefined;
    const resolvedCategoryName = category ? category.name : categoryName || 'Full Stack & Web Engineering';
    const resolvedCategoryId = category ? category.id : categoryId || 'cat-1';

    const newJob: Job = {
      id: `job-${uuidv4().substring(0, 8)}`,
      title: title.trim(),
      companyId: company.id,
      companyName: company.name,
      companyLogo: company.logo || 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=120',
      recruiterId: targetRecruiter.id,
      recruiterName: targetRecruiter.name,
      categoryId: resolvedCategoryId,
      categoryName: resolvedCategoryName,
      location: location.trim(),
      workplaceType: workplaceType || 'Hybrid',
      jobType: jobType || 'Full-time',
      experienceLevel: experienceLevel || 'Mid-level',
      salaryMin: Number(salaryMin) || 100000,
      salaryMax: Number(salaryMax) || 140000,
      salaryCurrency: salaryCurrency || 'USD',
      description: description.trim(),
      requirements: Array.isArray(requirements) ? requirements : requirements ? [requirements] : [],
      skills: Array.isArray(skills) ? skills : skills ? (skills as string).split(',').map((s: string) => s.trim()) : [],
      benefits: Array.isArray(benefits) ? benefits : benefits ? [benefits] : [],
      status: req.body.status === 'draft' ? 'draft' : 'active',
      isFeatured: Boolean(isFeatured),
      applicantsCount: 0,
      viewsCount: 1,
      expiresAt: expiresAt || '2026-12-31T23:59:59Z',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const auditLog: ActivityLog = {
      id: `act-${uuidv4().substring(0, 8)}`,
      companyId: newJob.companyId,
      actorUserId: req.user.id,
      actorName: req.user.name,
      action: 'CREATE',
      module: 'jobs',
      recordId: newJob.id,
      recordName: newJob.title,
      oldValues: null,
      newValues: sanitizeJobForAudit(newJob),
      createdAt: new Date().toISOString(),
    };

    await db.createJobWithAudit(newJob, auditLog);

    if (newJob.status === 'active') {
      setImmediate(() => {
        dispatchJobAlertsForPublishedJob(newJob).catch((err) =>
          console.error('[jobController] Background job alert dispatch failed:', err)
        );
      });
    }

    res.status(201).json({
      message: 'Job created successfully.',
      job: newJob,
    });
  } catch (err: any) {
    console.error('[jobController] createJob error:', err);
    res.status(500).json({ message: 'Error creating job posting', error: err.message });
  }
};

export const updateJob = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ message: 'Unauthorized' });
      return;
    }

    const id = req.params.id as string;
    const existing = await db.getJobById(id);

    if (!existing) {
      res.status(404).json({ message: 'Job not found.' });
      return;
    }

    // Cross-company isolation & RBAC:
    if (req.user.role === 'recruiter') {
      if (existing.companyId !== req.user.companyId) {
        res.status(403).json({
          message: 'Forbidden: You cannot modify jobs belonging to other companies.',
        });
        return;
      }
      // Recruiter can edit if assigned or if company admin
      if (existing.recruiterId !== req.user.id && req.user.companyRole !== 'admin') {
        res.status(403).json({
          message: 'Forbidden: You do not have permission to edit this job posting.',
        });
        return;
      }
    } else if (req.user.role !== 'admin' && existing.recruiterId !== req.user.id) {
      res.status(403).json({ message: 'You do not have permission to edit this job posting.' });
      return;
    }

    // Compute diff for audit log (ignoring counters and sensitive info)
    const allowedFields = [
      'title', 'categoryId', 'categoryName', 'location', 'workplaceType',
      'jobType', 'experienceLevel', 'salaryMin', 'salaryMax', 'salaryCurrency',
      'description', 'requirements', 'skills', 'benefits', 'status', 'isFeatured', 'expiresAt'
    ];

    const oldValues: Record<string, any> = {};
    const newValues: Record<string, any> = {};

    for (const key of allowedFields) {
      if (req.body[key] !== undefined) {
        const oldVal = (existing as any)[key];
        const newVal = req.body[key];
        const isOldArray = Array.isArray(oldVal);
        const isNewArray = Array.isArray(newVal);

        if (isOldArray || isNewArray) {
          if (JSON.stringify(oldVal || []) !== JSON.stringify(newVal || [])) {
            oldValues[key] = oldVal;
            newValues[key] = newVal;
          }
        } else if (oldVal !== newVal) {
          oldValues[key] = oldVal;
          newValues[key] = newVal;
        }
      }
    }

    let auditLog: ActivityLog | null = null;
    if (Object.keys(newValues).length > 0) {
      auditLog = {
        id: `act-${uuidv4().substring(0, 8)}`,
        companyId: existing.companyId,
        actorUserId: req.user.id,
        actorName: req.user.name,
        action: 'UPDATE',
        module: 'jobs',
        recordId: existing.id,
        recordName: req.body.title || existing.title,
        oldValues,
        newValues,
        createdAt: new Date().toISOString(),
      };
    }

    const updated = await db.updateJobWithAudit(id, req.body, auditLog);

    // Only trigger job alerts when a job transitions from non-active (e.g. draft) to active
    if (updated && existing.status !== 'active' && updated.status === 'active') {
      setImmediate(() => {
        dispatchJobAlertsForPublishedJob(updated).catch((err) =>
          console.error('[jobController] Background job alert dispatch on publish failed:', err)
        );
      });
    }

    res.json({ message: 'Job updated successfully.', job: updated });
  } catch (err: any) {
    console.error('[jobController] updateJob error:', err);
    res.status(500).json({ message: 'Error updating job posting', error: err.message });
  }
};

export const deleteJob = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ message: 'Unauthorized' });
      return;
    }

    const id = req.params.id as string;
    const existing = await db.getJobById(id);

    if (!existing) {
      res.status(404).json({ message: 'Job not found.' });
      return;
    }

    // Cross-company isolation & RBAC:
    if (req.user.role === 'recruiter') {
      if (existing.companyId !== req.user.companyId) {
        res.status(403).json({
          message: 'Forbidden: You cannot delete jobs belonging to other companies.',
        });
        return;
      }
      if (existing.recruiterId !== req.user.id && req.user.companyRole !== 'admin') {
        res.status(403).json({
          message: 'Forbidden: You do not have permission to delete this job posting.',
        });
        return;
      }
    } else if (req.user.role !== 'admin' && existing.recruiterId !== req.user.id) {
      res.status(403).json({ message: 'You do not have permission to delete this job posting.' });
      return;
    }

    const auditLog: ActivityLog = {
      id: `act-${uuidv4().substring(0, 8)}`,
      companyId: existing.companyId,
      actorUserId: req.user.id,
      actorName: req.user.name,
      action: 'DELETE',
      module: 'jobs',
      recordId: existing.id,
      recordName: existing.title,
      oldValues: sanitizeJobForAudit(existing),
      newValues: null,
      createdAt: new Date().toISOString(),
    };

    await db.deleteJobWithAudit(id, req.user.id, auditLog);
    res.json({ message: 'Job posting deleted successfully.' });
  } catch (err: any) {
    console.error('[jobController] deleteJob error:', err);
    res.status(500).json({ message: 'Error deleting job posting', error: err.message });
  }
};

export const assignJob = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ message: 'Unauthorized' });
      return;
    }

    const id = req.params.id as string;
    const { recruiterId } = req.body;

    if (!recruiterId || typeof recruiterId !== 'string') {
      res.status(400).json({ message: 'Target recruiterId is required.' });
      return;
    }

    const job = await db.getJobById(id);
    if (!job) {
      res.status(404).json({ message: 'Job not found.' });
      return;
    }

    // Authorization check:
    if (req.user.role === 'recruiter') {
      // Must belong to the job's company
      if (job.companyId !== req.user.companyId) {
        res.status(403).json({
          message: 'Forbidden: You cannot manage jobs belonging to other companies.',
        });
        return;
      }
      // Must be company admin or the current assigned recruiter
      if (req.user.companyRole !== 'admin' && job.recruiterId !== req.user.id) {
        res.status(403).json({
          message: 'Forbidden: Only company administrators can reassign jobs.',
        });
        return;
      }
    }

    // Target recruiter validation:
    const targetRecruiter = await db.getUserById(recruiterId);
    if (!targetRecruiter || targetRecruiter.role !== 'recruiter') {
      res.status(404).json({ message: 'Target recruiter account not found.' });
      return;
    }

    if (targetRecruiter.status !== 'active') {
      res.status(400).json({ message: 'Cannot assign job to an inactive recruiter.' });
      return;
    }

    // CRITICAL: Prevent cross-company assignment!
    if (targetRecruiter.companyId !== job.companyId) {
      res.status(400).json({
        message: 'Cannot reassign job: The target recruiter belongs to another company.',
      });
      return;
    }

    const auditLog: ActivityLog = {
      id: `act-${uuidv4().substring(0, 8)}`,
      companyId: job.companyId,
      actorUserId: req.user.id,
      actorName: req.user.name,
      action: 'UPDATE',
      module: 'jobs',
      recordId: job.id,
      recordName: job.title,
      oldValues: {
        recruiterId: job.recruiterId,
        recruiterName: job.recruiterName,
      },
      newValues: {
        recruiterId: targetRecruiter.id,
        recruiterName: targetRecruiter.name,
      },
      createdAt: new Date().toISOString(),
    };

    const updatedJob = await db.updateJobWithAudit(
      id,
      {
        recruiterId: targetRecruiter.id,
        recruiterName: targetRecruiter.name,
      },
      auditLog
    );

    // Update applications for this job with the newly assigned recruiter
    const jobApplications = await db.getApplicationsByJobId(id);
    for (const app of jobApplications) {
      await db.updateApplication(app.id, {
        assignedRecruiterId: targetRecruiter.id,
        assignedRecruiterName: targetRecruiter.name,
      });
    }

    res.json({
      message: `Job posting successfully reassigned to ${targetRecruiter.name}.`,
      job: updatedJob,
    });
  } catch (err: any) {
    console.error('[jobController] assignJob error:', err);
    res.status(500).json({ message: 'Error assigning job', error: err.message });
  }
};

export const getRecruiterJobs = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ message: 'Unauthorized' });
      return;
    }

    const { scope, companyId, recruiterId } = req.query;

    let jobs = await db.getJobs();
    jobs = jobs.filter((j) => !j.deletedAt);

    if (req.user.role === 'recruiter') {
      // Isolate to company
      jobs = jobs.filter((j) => j.companyId === req.user!.companyId);

      if (recruiterId && typeof recruiterId === 'string') {
        jobs = jobs.filter((j) => j.recruiterId === recruiterId);
      } else if (scope !== 'company') {
        // By default, return jobs assigned to the logged-in recruiter
        jobs = jobs.filter((j) => j.recruiterId === req.user!.id);
      }
    } else if (req.user.role === 'admin') {
      if (companyId && typeof companyId === 'string') {
        jobs = jobs.filter((j) => j.companyId === companyId);
      }
      if (recruiterId && typeof recruiterId === 'string') {
        jobs = jobs.filter((j) => j.recruiterId === recruiterId);
      }
    }

    res.json({ total: jobs.length, jobs });
  } catch (err: any) {
    console.error('[jobController] getRecruiterJobs error:', err);
    res.status(500).json({ message: 'Error retrieving recruiter jobs', error: err.message });
  }
};

export const reportJob = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ message: 'Unauthorized' });
      return;
    }

    const id = req.params.id as string;
    const { reason, details } = req.body;

    if (!reason) {
      res.status(400).json({ message: 'Reason for report is required.' });
      return;
    }

    const targetJob = await db.getJobById(id);
    if (!targetJob) {
      res.status(404).json({ message: 'Job posting not found.' });
      return;
    }

    const newReport: ReportedJob = {
      id: `rep-${uuidv4().substring(0, 8)}`,
      jobId: id,
      jobTitle: targetJob.title,
      companyName: targetJob.companyName,
      reportedByUserId: req.user.id,
      reportedByName: req.user.name,
      reason,
      details: details || '',
      status: 'pending',
      createdAt: new Date().toISOString(),
    };

    await db.createReportedJob(newReport);

    res.status(201).json({
      message: 'Job report filed. Our compliance team will review.',
      report: newReport,
    });
  } catch (err: any) {
    console.error('[jobController] reportJob error:', err);
    res.status(500).json({ message: 'Error reporting job', error: err.message });
  }
};
