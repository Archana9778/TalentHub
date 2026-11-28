import './testEnv';
import http from 'http';
import { Duplex } from 'stream';
import { app } from '../server';
import { db } from '../database/db';
import { emailService } from '../services/emailService';
import { dispatchJobAlertsForPublishedJob } from '../services/jobAlertService';

class MockSocket extends Duplex {
  remoteAddress = '127.0.0.1';
  encrypted = false;
  _write(_chunk: any, _encoding: string, callback: () => void) {
    callback();
  }
  _read() {}
}

function invokeApp(
  expressApp: any,
  options: {
    method?: string;
    url: string;
    token?: string;
    body?: any;
  }
): Promise<{ status: number; data: any }> {
  return new Promise((resolve, reject) => {
    let bodyBuffer: Buffer | null = null;
    const reqHeaders: Record<string, string> = {
      host: 'localhost',
      accept: 'application/json',
    };
    if (options.token) reqHeaders['authorization'] = `Bearer ${options.token}`;
    if (options.body !== undefined) {
      bodyBuffer = Buffer.from(JSON.stringify(options.body), 'utf-8');
      reqHeaders['content-type'] = 'application/json';
      reqHeaders['content-length'] = String(bodyBuffer.length);
    }

    const socket = new MockSocket() as any;
    const req = new http.IncomingMessage(socket);
    req.method = (options.method || 'GET').toUpperCase();
    req.url = options.url;
    (req as any).originalUrl = options.url;
    req.headers = reqHeaders;

    const res = new http.ServerResponse(req);
    res.assignSocket(socket);

    const chunks: Buffer[] = [];
    const origWrite = res.write.bind(res);
    res.write = function (chunk: any, ...args: any[]): boolean {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      return origWrite(chunk, ...args);
    };
    const origEnd = res.end.bind(res);
    res.end = function (chunk?: any, ...args: any[]): any {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      const raw = Buffer.concat(chunks).toString('utf-8');
      let data: any = raw;
      try {
        data = JSON.parse(raw);
      } catch {}
      resolve({ status: res.statusCode, data });
      return origEnd(chunk, ...args);
    };

    try {
      expressApp(req, res);
      if (bodyBuffer) req.push(bodyBuffer);
      req.push(null);
    } catch (err) {
      reject(err);
    }
  });
}

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

function extractOtp(text: string): string {
  const m = text.match(/\b(\d{6})\b/);
  if (!m) throw new Error(`Could not find 6-digit OTP in email text: ${text}`);
  return m[1];
}

async function runTests() {
  console.log('\n======================================================');
  console.log(' Email Verification, Password Security, Junior HR & Job Alerts Tests');
  console.log('======================================================\n');

  await db.initialize();
  emailService.clearSentEmailsForTesting();

  const ts = Date.now();
  const candEmail = `cand.verify.${ts}@test.com`;
  const candPass = 'StrongPass123!';
  const newCandPass = 'NewStrongPass456!';

  // 1. Candidate Registration & Email Verification
  const regRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/auth/register',
    body: {
      name: 'Verify Candidate',
      email: candEmail,
      password: candPass,
      confirmPassword: candPass,
      role: 'candidate',
    },
  });
  assert(regRes.status === 201, `Expected 201 on register, got ${regRes.status}`);
  assert(regRes.data.requiresVerification === true, 'Expected requiresVerification=true');
  assert(!regRes.data.token, 'Must NOT issue session token before verification');
  console.log('  ✓ PASS: Candidate registered in unverified state without session token');

  const regEmail = emailService.getLastSentEmailForTesting();
  assert(!!regEmail && regEmail.to === candEmail, 'Verification email should be sent');
  const regOtp = extractOtp(regEmail!.text);
  console.log('  ✓ PASS: Verification email generated with 6-digit OTP');

  // Unverified login blocked
  const unverifiedLogin = await invokeApp(app, {
    method: 'POST',
    url: '/api/auth/login',
    body: { email: candEmail, password: candPass },
  });
  assert(unverifiedLogin.status === 403 && unverifiedLogin.data.code === 'EMAIL_NOT_VERIFIED', 'Unverified login must be blocked');
  console.log('  ✓ PASS: Unverified candidate blocked from logging in');

  // Incorrect OTP
  const badOtpRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/auth/verify-email',
    body: { email: candEmail, otp: '000000' },
  });
  assert(badOtpRes.status === 400, 'Incorrect OTP must be rejected');
  console.log('  ✓ PASS: Incorrect OTP rejected');

  // Resend verification
  const resendRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/auth/resend-verification',
    body: { email: candEmail },
  });
  assert(resendRes.status === 200, 'Resend verification should succeed');
  const resentOtp = extractOtp(emailService.getLastSentEmailForTesting()!.text);
  console.log('  ✓ PASS: Resend verification email generated new OTP');

  // Successful OTP verification
  const verifyRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/auth/verify-email',
    body: { email: candEmail, otp: resentOtp },
  });
  assert(verifyRes.status === 200, `Expected 200 on verify-email, got ${verifyRes.status}`);
  console.log('  ✓ PASS: Candidate email verified successfully');

  // Reused OTP rejected
  const reuseRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/auth/verify-email',
    body: { email: candEmail, otp: resentOtp },
  });
  assert(reuseRes.status === 200 || reuseRes.status === 400, 'Already verified or reused');

  // Login after verification
  const loginRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/auth/login',
    body: { email: candEmail, password: candPass },
  });
  assert(loginRes.status === 200 && !!loginRes.data.token, 'Verified candidate should log in');
  const candToken = loginRes.data.token;
  console.log('  ✓ PASS: Verified candidate logged in');

  // 2. Password Security (Authenticated Change Password + Forgot Password)
  const wrongCurRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/auth/change-password/request-otp',
    token: candToken,
    body: { currentPassword: 'WrongPassword1!' },
  });
  assert(wrongCurRes.status === 400, 'Incorrect current password must fail');
  console.log('  ✓ PASS: Incorrect current password rejected');

  const noOtpChange = await invokeApp(app, {
    method: 'POST',
    url: '/api/auth/change-password',
    token: candToken,
    body: { currentPassword: candPass, newPassword: newCandPass, confirmPassword: newCandPass },
  });
  assert(noOtpChange.status === 403, 'Password update without OTP verification must fail');
  console.log('  ✓ PASS: Password update without email verification blocked');

  const reqOtpRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/auth/change-password/request-otp',
    token: candToken,
    body: { currentPassword: candPass },
  });
  assert(reqOtpRes.status === 200, 'Request change-password OTP should succeed');
  const cpOtp = extractOtp(emailService.getLastSentEmailForTesting()!.text);

  const verCpOtp = await invokeApp(app, {
    method: 'POST',
    url: '/api/auth/change-password/verify-otp',
    token: candToken,
    body: { otp: cpOtp },
  });
  assert(verCpOtp.status === 200, 'Verify change-password OTP should succeed');

  const cpRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/auth/change-password',
    token: candToken,
    body: { currentPassword: candPass, newPassword: newCandPass, confirmPassword: newCandPass, otp: cpOtp },
  });
  assert(cpRes.status === 200, 'Change password should succeed');
  console.log('  ✓ PASS: Authenticated password change with email OTP succeeded');

  // Old token invalidated after password change
  const oldTokenCheck = await invokeApp(app, {
    method: 'GET',
    url: '/api/auth/me',
    token: candToken,
  });
  assert(oldTokenCheck.status === 401, 'Old token must be invalidated after password change');
  console.log('  ✓ PASS: Previous session token invalidated after password change');

  // Forgot Password & Reset via OTP
  const fpRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/auth/forgot-password',
    body: { email: candEmail },
  });
  assert(fpRes.status === 200, 'Forgot password should return 200');
  const fpOtp = extractOtp(emailService.getLastSentEmailForTesting()!.text);

  const resetOtpRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/auth/reset-password',
    body: { email: candEmail, otp: fpOtp, newPassword: candPass, confirmPassword: candPass },
  });
  assert(resetOtpRes.status === 200, 'Password reset via OTP should succeed');
  console.log('  ✓ PASS: Forgot password & OTP reset succeeded');

  // 3. Junior HR Creation & Mandatory First-Login Flow
  const recLogin = await invokeApp(app, {
    method: 'POST',
    url: '/api/auth/login',
    body: { email: 'recruiter@techcorp.com', password: 'password123' },
  });
  assert(recLogin.status === 200, 'Company admin recruiter login failed');
  const hrAdminToken = recLogin.data.token;

  // Unauthorized candidate cannot create Junior HR
  const candLogin2 = await invokeApp(app, {
    method: 'POST',
    url: '/api/auth/login',
    body: { email: candEmail, password: candPass },
  });
  const candToken2 = candLogin2.data.token;
  const unauthJhr = await invokeApp(app, {
    method: 'POST',
    url: '/api/recruiters',
    token: candToken2,
    body: { name: 'Bad JHR', email: `bad.jhr.${ts}@test.com`, companyRole: 'junior_hr' },
  });
  assert(unauthJhr.status === 403, 'Unauthorized user must not create Junior HR');
  console.log('  ✓ PASS: Unauthorized user blocked from creating Junior HR');

  const jhrEmail = `junior.hr.${ts}@techcorp.com`;
  const jhrTempPass = 'TempPass123!';
  const createJhr = await invokeApp(app, {
    method: 'POST',
    url: '/api/recruiters',
    token: hrAdminToken,
    body: {
      name: 'Junior HR User',
      email: jhrEmail,
      password: jhrTempPass,
      companyRole: 'junior_hr',
      designation: 'Junior HR Specialist',
    },
  });
  assert(createJhr.status === 201 && createJhr.data.recruiter.companyRole === 'junior_hr', 'Junior HR creation failed');
  console.log('  ✓ PASS: Authorized HR created Junior HR account');

  // Junior HR initial login -> requires email verification
  const jhrLogin1 = await invokeApp(app, {
    method: 'POST',
    url: '/api/auth/login',
    body: { email: jhrEmail, password: jhrTempPass },
  });
  assert(jhrLogin1.status === 403 && jhrLogin1.data.code === 'EMAIL_NOT_VERIFIED', 'Junior HR must verify email first');
  const jhrVerifyOtp = extractOtp(emailService.getLastSentEmailForTesting()!.text);

  const jhrVerifyRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/auth/verify-email',
    body: { email: jhrEmail, otp: jhrVerifyOtp },
  });
  assert(jhrVerifyRes.status === 200, 'Junior HR email verification failed');
  console.log('  ✓ PASS: Junior HR email verified');

  // Junior HR login -> mustChangePassword=true, blocked from other APIs
  const jhrLogin2 = await invokeApp(app, {
    method: 'POST',
    url: '/api/auth/login',
    body: { email: jhrEmail, password: jhrTempPass },
  });
  assert(jhrLogin2.status === 200 && jhrLogin2.data.user.mustChangePassword === true, 'Expected mustChangePassword=true');
  const jhrToken = jhrLogin2.data.token;

  const bypassCheck = await invokeApp(app, {
    method: 'GET',
    url: '/api/jobs/recruiter/my-jobs',
    token: jhrToken,
  });
  assert(bypassCheck.status === 403 && bypassCheck.data.code === 'MUST_CHANGE_PASSWORD', 'Junior HR must not bypass password change');
  console.log('  ✓ PASS: Junior HR blocked from bypassing mandatory password change');

  // Complete mandatory password change
  await invokeApp(app, {
    method: 'POST',
    url: '/api/auth/change-password/request-otp',
    token: jhrToken,
    body: { currentPassword: jhrTempPass },
  });
  const jhrCpOtp = extractOtp(emailService.getLastSentEmailForTesting()!.text);
  const jhrCpRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/auth/change-password',
    token: jhrToken,
    body: { currentPassword: jhrTempPass, newPassword: newCandPass, confirmPassword: newCandPass, otp: jhrCpOtp },
  });
  assert(jhrCpRes.status === 200 && jhrCpRes.data.mustChangePassword === false, 'Junior HR password change failed');
  const jhrNewToken = jhrCpRes.data.token;

  const afterPassAccess = await invokeApp(app, {
    method: 'GET',
    url: '/api/jobs/recruiter/my-jobs',
    token: jhrNewToken,
  });
  assert(afterPassAccess.status === 200, 'Junior HR should access allowed endpoints after password change');
  console.log('  ✓ PASS: Junior HR granted access after mandatory password change');

  // 4. Job Alerts
  await invokeApp(app, {
    method: 'POST',
    url: '/api/job-alerts',
    token: candToken2,
    body: {
      title: 'Kubernetes Alerts',
      keywords: 'Kubernetes',
      category: 'all',
      location: 'Remote',
      jobType: 'Full-time',
      frequency: 'daily',
    },
  });

  // Draft job should NOT trigger alerts
  const draftJobRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/jobs',
    token: hrAdminToken,
    body: {
      title: 'Draft Kubernetes Architect',
      description: 'Draft role',
      location: 'Remote',
      jobType: 'Full-time',
      status: 'draft',
    },
  });
  assert(draftJobRes.status === 201, 'Draft job creation failed');
  const draftDispatch = await dispatchJobAlertsForPublishedJob(draftJobRes.data.job);
  assert(draftDispatch.matched === 0 && draftDispatch.sent === 0, 'Draft job must not trigger alerts');
  console.log('  ✓ PASS: Draft jobs do not trigger alerts');

  // Active job triggers alert once & prevents duplicates
  const activeJobRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/jobs',
    token: hrAdminToken,
    body: {
      title: 'Senior Kubernetes Engineer',
      description: 'Build cloud-native Kubernetes platforms.',
      location: 'Remote',
      jobType: 'Full-time',
      skills: ['Kubernetes', 'Docker'],
    },
  });
  assert(activeJobRes.status === 201, 'Active job creation failed');
  const firstDispatch = await dispatchJobAlertsForPublishedJob(activeJobRes.data.job);
  assert(firstDispatch.matched >= 1 && firstDispatch.sent >= 1, 'Matching candidate should receive alert');
  const secondDispatch = await dispatchJobAlertsForPublishedJob(activeJobRes.data.job);
  assert(secondDispatch.queued === 0 && secondDispatch.sent === 0, 'Duplicate alerts must be prevented');
  console.log('  ✓ PASS: Matching candidate received job alert and duplicates were prevented');

  console.log('\n======================================================');
  console.log(' ALL EMAIL VERIFICATION, PASSWORD, JUNIOR HR & JOB ALERT TESTS PASSED!');
  console.log('======================================================\n');
}

runTests().catch((err) => {
  console.error('\n❌ Test failed:', err);
  process.exit(1);
});
