import crypto from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import { db } from '../database/db';
import { EmailOtpVerification, OtpPurpose } from '../types';

export const OTP_EXPIRY_MINUTES = 10;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_RESEND_COOLDOWN_SECONDS = 60;

export function hashOtpSecret(value: string): string {
  return crypto.createHash('sha256').update(value.trim()).digest('hex');
}

export function generateNumericOtp(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export function generateVerificationToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export async function issueOtpForUser(params: {
  userId: string;
  email: string;
  purpose: OtpPurpose;
  expiresMinutes?: number;
  includeLinkToken?: boolean;
}): Promise<{ otp: string; token?: string; record: EmailOtpVerification }> {
  const { userId, email, purpose, expiresMinutes = OTP_EXPIRY_MINUTES, includeLinkToken = false } = params;

  // Invalidate any prior unused OTPs for this user and purpose
  await db.invalidateUserOtps(userId, purpose);

  const otp = generateNumericOtp();
  const token = includeLinkToken ? generateVerificationToken() : undefined;

  const record: EmailOtpVerification = {
    id: `otp-${uuidv4().substring(0, 8)}`,
    userId,
    email: email.trim().toLowerCase(),
    purpose,
    otpHash: hashOtpSecret(otp),
    tokenHash: token ? hashOtpSecret(token) : null,
    attempts: 0,
    maxAttempts: OTP_MAX_ATTEMPTS,
    expiresAt: new Date(Date.now() + expiresMinutes * 60 * 1000).toISOString(),
    verifiedAt: null,
    usedAt: null,
    createdAt: new Date().toISOString(),
  };

  await db.createOtpVerification(record);
  return { otp, token, record };
}

export async function checkResendCooldown(userId: string, purpose: OtpPurpose): Promise<number> {
  if (process.env.NODE_ENV === 'test') return 0;
  const latest = await db.getLatestOtpForUser(userId, purpose);
  if (!latest) return 0;
  const elapsedSec = (Date.now() - new Date(latest.createdAt).getTime()) / 1000;
  if (elapsedSec < OTP_RESEND_COOLDOWN_SECONDS) {
    return Math.ceil(OTP_RESEND_COOLDOWN_SECONDS - elapsedSec);
  }
  return 0;
}

export async function verifyOtpForUser(params: {
  userId: string;
  purpose: OtpPurpose;
  otp: string;
  markUsedImmediately?: boolean;
}): Promise<{ valid: boolean; error?: string; status?: number; record?: EmailOtpVerification }> {
  const { userId, purpose, otp, markUsedImmediately = false } = params;
  const record = await db.getLatestOtpForUser(userId, purpose);

  if (!record || record.usedAt) {
    return { valid: false, status: 400, error: 'Invalid or expired verification code. Please request a new one.' };
  }

  if (new Date(record.expiresAt).getTime() <= Date.now()) {
    await db.markOtpUsed(record.id);
    return { valid: false, status: 400, error: 'Verification code has expired. Please request a new one.' };
  }

  if (record.attempts >= record.maxAttempts) {
    await db.markOtpUsed(record.id);
    return {
      valid: false,
      status: 429,
      error: 'Too many invalid verification attempts. Please request a new verification code.',
    };
  }

  const incomingHash = hashOtpSecret(otp);
  const expectedBuf = Buffer.from(record.otpHash, 'hex');
  const incomingBuf = Buffer.from(incomingHash, 'hex');
  const matches = expectedBuf.length === incomingBuf.length && crypto.timingSafeEqual(expectedBuf, incomingBuf);

  if (!matches) {
    await db.incrementOtpAttempts(record.id);
    const remaining = Math.max(0, record.maxAttempts - (record.attempts + 1));
    return {
      valid: false,
      status: 400,
      error:
        remaining > 0
          ? `Invalid verification code. ${remaining} attempt(s) remaining.`
          : 'Too many invalid verification attempts. Please request a new verification code.',
    };
  }

  await db.markOtpVerified(record.id);
  if (markUsedImmediately) {
    await db.markOtpUsed(record.id);
  }

  return { valid: true, record };
}
