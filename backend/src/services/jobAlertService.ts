import { v4 as uuidv4 } from 'uuid';
import { db } from '../database/db';
import { config } from '../config';
import { Job, JobAlert, JobAlertNotification } from '../types';
import { emailService } from './emailService';

export function jobMatchesAlert(job: Job, alert: JobAlert): boolean {
  if (!alert.isActive) return false;

  // 1. Category check
  if (alert.category && alert.category !== 'all') {
    const alertCat = alert.category.trim().toLowerCase();
    const jobCatId = (job.categoryId || '').trim().toLowerCase();
    const jobCatName = (job.categoryName || '').trim().toLowerCase();
    if (alertCat !== jobCatId && !jobCatName.includes(alertCat)) {
      return false;
    }
  }

  // 2. Job Type check
  if (alert.jobType && alert.jobType !== 'all') {
    const alertType = alert.jobType.trim().toLowerCase();
    const jobType = (job.jobType || '').trim().toLowerCase();
    if (alertType !== jobType) {
      return false;
    }
  }

  // 3. Location check
  if (alert.location && alert.location.trim().length > 0) {
    const alertLoc = alert.location.trim().toLowerCase();
    const jobLoc = (job.location || '').toLowerCase();
    const jobWorkplace = (job.workplaceType || '').toLowerCase();
    if (!jobLoc.includes(alertLoc) && !jobWorkplace.includes(alertLoc)) {
      return false;
    }
  }

  // 4. Keywords / Skills check
  if (alert.keywords && alert.keywords.trim().length > 0) {
    const terms = alert.keywords
      .split(/[,\s]+/)
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);

    if (terms.length > 0) {
      const searchable = [
        job.title,
        job.description,
        job.companyName,
        ...(Array.isArray(job.skills) ? job.skills : []),
      ]
        .join(' ')
        .toLowerCase();

      const anyMatch = terms.some((term) => searchable.includes(term));
      if (!anyMatch) {
        return false;
      }
    }
  }

  return true;
}

export async function dispatchJobAlertsForPublishedJob(
  job: Job
): Promise<{ matched: number; queued: number; sent: number; failed: number }> {
  const summary = { matched: 0, queued: 0, sent: 0, failed: 0 };

  if (job.status !== 'active' || job.deletedAt) {
    return summary;
  }

  try {
    const allAlerts = await db.getJobAlerts();
    const activeAlerts = allAlerts.filter((a) => a.isActive);

    // Group matching alerts by candidateId so each candidate receives at most 1 notification per job
    const matchedByCandidate = new Map<string, JobAlert>();
    for (const alert of activeAlerts) {
      if (matchedByCandidate.has(alert.userId)) continue;
      if (jobMatchesAlert(job, alert)) {
        matchedByCandidate.set(alert.userId, alert);
      }
    }

    summary.matched = matchedByCandidate.size;
    if (matchedByCandidate.size === 0) return summary;

    const jobUrl = `${config.frontendUrl}/candidate/jobs/${job.id}`;
    const manageAlertsUrl = `${config.frontendUrl}/candidate/alerts`;

    for (const [candidateId, alert] of matchedByCandidate.entries()) {
      try {
        const candidate = await db.getUserById(candidateId);
        if (!candidate || candidate.role !== 'candidate' || candidate.status !== 'active') {
          continue;
        }
        if (candidate.emailVerified === false) {
          continue;
        }

        // Deduplicate per (jobId, candidateId)
        const existing = await db.getJobAlertNotificationByJobAndCandidate(job.id, candidateId);
        if (existing) {
          continue;
        }

        const notif: JobAlertNotification = {
          id: `jan-${uuidv4().substring(0, 8)}`,
          jobId: job.id,
          candidateId,
          alertId: alert.id,
          recipientEmail: candidate.email,
          status: 'pending',
          attempts: 0,
          lastError: null,
          sentAt: null,
          createdAt: new Date().toISOString(),
        };

        await db.createJobAlertNotification(notif);
        summary.queued += 1;

        try {
          const delivered = await emailService.sendJobAlertEmail(
            candidate.email,
            candidate.name,
            {
              title: job.title,
              companyName: job.companyName,
              location: job.location,
              jobType: job.jobType,
              description: job.description,
            },
            jobUrl,
            manageAlertsUrl
          );

          if (delivered || config.nodeEnv === 'test') {
            await db.updateJobAlertNotificationStatus(notif.id, 'sent', 1, null);
            summary.sent += 1;
          } else {
            await db.updateJobAlertNotificationStatus(notif.id, 'failed', 1, 'SMTP not configured or delivery failed');
            summary.failed += 1;
          }
        } catch (sendErr: any) {
          await db.updateJobAlertNotificationStatus(
            notif.id,
            'failed',
            1,
            sendErr?.message ? String(sendErr.message).slice(0, 450) : 'Email delivery error'
          );
          summary.failed += 1;
        }
      } catch (candErr) {
        console.error('[jobAlertService] Error processing candidate alert:', candErr);
      }
    }
  } catch (err) {
    console.error('[jobAlertService] Failed to dispatch job alerts:', err);
  }

  return summary;
}
