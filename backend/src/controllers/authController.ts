import { Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import { db } from '../database/db';
import { config } from '../config';
import { AuthRequest } from '../middleware/auth';
import { User, UserRole, Company, PasswordResetToken, RevokedToken } from '../types';
import { validatePasswordPolicy } from '../utils/passwordPolicy';
import { emailService } from '../services/emailService';
import { AzureDocumentIntelligenceService } from '../services/aiResumeParser';
import {
  issueOtpForUser,
  verifyOtpForUser,
  checkResendCooldown,
  hashOtpSecret,
  OTP_EXPIRY_MINUTES,
} from '../services/otpService';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const setAuthCookie = (res: Response, token: string): void => {
  const isProduction = config.nodeEnv === 'production';
  res.cookie(config.authCookieName, token, {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? 'strict' : 'lax',
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
  });
};

export const clearAuthCookie = (res: Response): void => {
  const isProduction = config.nodeEnv === 'production';
  res.clearCookie(config.authCookieName, {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? 'strict' : 'lax',
    path: '/',
  });
};

const sanitizeUser = (user: User) => {
  const { password: _, ...userSafe } = user;
  return userSafe;
};

// ==========================================
// REGISTRATION
// ==========================================
export const register = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { email, password, confirmPassword, name, role, companyName, title, location } = req.body;

    // 1. Required field checks
    if (!name || typeof name !== 'string' || !name.trim()) {
      res.status(400).json({ message: 'Full name is required.' });
      return;
    }
    if (name.trim().length < 2 || name.trim().length > 150) {
      res.status(400).json({ message: 'Full name must be between 2 and 150 characters.' });
      return;
    }

    if (!email || typeof email !== 'string' || !email.trim()) {
      res.status(400).json({ message: 'Email address is required.' });
      return;
    }
    const normalizedEmail = email.trim().toLowerCase();
    if (!EMAIL_REGEX.test(normalizedEmail)) {
      res.status(400).json({ message: 'Please provide a valid email address.' });
      return;
    }

    // 2. Strict Role Validation
    const requestedRole = typeof role === 'string' ? role.trim().toLowerCase() : 'candidate';
    if (requestedRole === 'admin' || requestedRole === 'administrator') {
      res.status(403).json({
        message: 'Public registration as administrator is not permitted. Admin accounts must be provisioned by a platform administrator.',
      });
      return;
    }
    if (requestedRole !== 'candidate' && requestedRole !== 'recruiter') {
      res.status(400).json({
        message: 'Invalid role selection. Must be either "candidate" or "recruiter".',
      });
      return;
    }
    const assignedRole: UserRole = requestedRole;

    // 3. Role-specific validation
    if (assignedRole === 'recruiter') {
      if (!companyName || typeof companyName !== 'string' || !companyName.trim()) {
        res.status(400).json({ message: 'Company or organization name is required for recruiter registration.' });
        return;
      }
      if (companyName.trim().length < 2 || companyName.trim().length > 150) {
        res.status(400).json({ message: 'Company name must be between 2 and 150 characters.' });
        return;
      }

      // Check trimmed, case-insensitive duplicate company name
      const trimmedCompanyName = companyName.trim();
      const existingCompany = await db.getCompanyByName(trimmedCompanyName);
      if (existingCompany) {
        res.status(409).json({
          message:
            'A company with this name already exists. To join an existing organization, please have your Company Administrator add your account from Recruiter Management.',
        });
        return;
      }
    }

    // 4. Password Policy Validation
    if (!password || typeof password !== 'string') {
      res.status(400).json({ message: 'Password is required.' });
      return;
    }
    if (confirmPassword !== undefined && password !== confirmPassword) {
      res.status(400).json({ message: 'Passwords do not match.' });
      return;
    }

    const passwordCheck = validatePasswordPolicy(password, {
      email: normalizedEmail,
      name: name.trim(),
    });

    if (!passwordCheck.valid) {
      res.status(400).json({
        message: passwordCheck.errors[0] || 'Password does not meet complexity requirements.',
        errors: passwordCheck.errors,
      });
      return;
    }

    // 5. Duplicate account check
    const existingUser = await db.getUserByEmail(normalizedEmail);
    if (existingUser) {
      res.status(409).json({ message: 'An account with this email address already exists.' });
      return;
    }

    // 6. Secure password hashing
    const hashedPassword = await bcrypt.hash(password, 10);

    let userToReturn: User;

    if (assignedRole === 'recruiter') {
      const trimmedCompanyName = companyName.trim();
      const newCompany: Company = {
        id: `comp-${uuidv4().substring(0, 8)}`,
        name: trimmedCompanyName,
        description: `${trimmedCompanyName} hiring organization`,
        logo: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=120',
        website: '',
        email: normalizedEmail,
        contactNumber: '',
        phone: '',
        address: '',
        location: location?.trim() || 'Remote, US',
        industry: 'Technology',
        size: '1-50 employees',
        verified: false,
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      const newUser: User = {
        id: `user-${uuidv4().substring(0, 8)}`,
        email: normalizedEmail,
        password: hashedPassword,
        name: name.trim(),
        role: 'recruiter',
        companyRole: 'admin', // First authorized account creating a new company is Company Admin
        companyId: newCompany.id,
        companyName: newCompany.name,
        status: 'active',
        tokenVersion: 1,
        lastLoginAt: new Date().toISOString(),
        title: title?.trim() || 'Talent Acquisition',
        location: location?.trim() || 'Remote, US',
        avatarUrl: `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(name.trim())}`,
        experience: [],
        education: [],
        createdAt: new Date().toISOString(),
      };

      const result = await db.registerRecruiterWithCompany(newUser, newCompany);
      userToReturn = result.user;

      try {
        await db.createActivityLog({
          id: `act-${uuidv4().substring(0, 8)}`,
          companyId: newCompany.id,
          actorUserId: newUser.id,
          actorName: newUser.name,
          action: 'CREATE',
          module: 'COMPANY',
          recordId: newCompany.id,
          recordName: newCompany.name,
          oldValues: null,
          newValues: {
            id: newCompany.id,
            name: newCompany.name,
            adminEmail: newUser.email,
            adminName: newUser.name,
          },
          createdAt: new Date().toISOString(),
        });
      } catch (logErr) {
        console.error('Failed to log company creation activity:', logErr);
      }
    } else {
      const newUser: User = {
        id: `user-${uuidv4().substring(0, 8)}`,
        email: normalizedEmail,
        password: hashedPassword,
        name: name.trim(),
        role: 'candidate',
        status: 'active',
        tokenVersion: 1,
        emailVerified: false,
        mustChangePassword: false,
        lastLoginAt: new Date().toISOString(),
        title: title?.trim() || 'Software Engineer',
        location: location?.trim() || 'Remote, US',
        avatarUrl: `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(name.trim())}`,
        skills: [],
        experience: [],
        education: [],
        createdAt: new Date().toISOString(),
      };

      await db.createUser(newUser);
      userToReturn = newUser;

      // Issue 10-minute OTP & verification link; do NOT issue an authenticated session yet
      const { otp, token: verifyToken } = await issueOtpForUser({
        userId: newUser.id,
        email: newUser.email,
        purpose: 'REGISTER_VERIFY',
        expiresMinutes: OTP_EXPIRY_MINUTES,
        includeLinkToken: true,
      });
      const verifyUrl = `${config.frontendUrl}/verify-email?token=${verifyToken}&email=${encodeURIComponent(newUser.email)}`;
      await emailService.sendRegistrationVerificationEmail(
        newUser.email,
        newUser.name,
        otp,
        verifyUrl,
        OTP_EXPIRY_MINUTES
      );

      res.status(201).json({
        message: 'Account created. Please verify your email address using the code sent to your inbox.',
        requiresVerification: true,
        email: newUser.email,
        user: sanitizeUser(userToReturn),
      });
      return;
    }

    const jti = uuidv4();
    const token = jwt.sign(
      {
        id: userToReturn.id,
        email: userToReturn.email,
        role: userToReturn.role,
        companyId: userToReturn.companyId,
        companyRole: userToReturn.companyRole,
        tokenVersion: 1,
        jti,
      },
      config.jwtSecret,
      { expiresIn: config.jwtExpiresIn as jwt.SignOptions['expiresIn'] }
    );

    setAuthCookie(res, token);

    res.status(201).json({
      message: 'Account registered successfully.',
      token,
      user: sanitizeUser(userToReturn),
    });
  } catch (error: any) {
    if (error.code === 'COMPANY_ALREADY_EXISTS') {
      res.status(409).json({ message: error.message });
      return;
    }
    res.status(500).json({ message: 'Server error during registration.', error: error.message });
  }
};

// ==========================================
// LOGIN
// ==========================================
export const login = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { email, password } = req.body;

    if (!email || !password || typeof email !== 'string' || typeof password !== 'string') {
      res.status(400).json({ message: 'Please provide both email and password.' });
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    const user = await db.getUserByEmail(normalizedEmail);

    // Timing attack mitigation: run dummy compare if user does not exist
    if (!user || !user.password) {
      await bcrypt.compare(password, '$2b$10$w8T0M4j6fI8dG8X5r4XwYeS0H1Kq9uVqB9zN3bQ5r7s9t1v3x5z7a');
      res.status(401).json({ message: 'Invalid email or password.' });
      return;
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      res.status(401).json({ message: 'Invalid email or password.' });
      return;
    }

    if (user.status === 'suspended') {
      res.status(403).json({ message: 'Your account has been suspended by an administrator.' });
      return;
    }

    if (user.emailVerified === false) {
      const purpose = user.companyRole === 'junior_hr' ? 'JUNIOR_HR_VERIFY' : 'REGISTER_VERIFY';
      const cooldown = await checkResendCooldown(user.id, purpose);
      if (cooldown === 0) {
        const { otp, token: verifyToken } = await issueOtpForUser({
          userId: user.id,
          email: user.email,
          purpose,
          expiresMinutes: OTP_EXPIRY_MINUTES,
          includeLinkToken: true,
        });
        const verifyUrl = `${config.frontendUrl}/verify-email?token=${verifyToken}&email=${encodeURIComponent(user.email)}`;
        await emailService.sendRegistrationVerificationEmail(
          user.email,
          user.name,
          otp,
          verifyUrl,
          OTP_EXPIRY_MINUTES
        );
      }
      res.status(403).json({
        code: 'EMAIL_NOT_VERIFIED',
        requiresVerification: true,
        email: user.email,
        message: 'Please verify your email address before signing in. A verification code has been sent to your email.',
      });
      return;
    }

    const tokenVersion = user.tokenVersion || 1;
    await db.updateUser(user.id, {
      lastLoginAt: new Date().toISOString(),
    });

    const jti = uuidv4();
    const token = jwt.sign(
      {
        id: user.id,
        email: user.email,
        role: user.role,
        companyId: user.companyId,
        companyRole: user.companyRole,
        tokenVersion,
        jti,
      },
      config.jwtSecret,
      { expiresIn: config.jwtExpiresIn as jwt.SignOptions['expiresIn'] }
    );

    setAuthCookie(res, token);

    res.json({
      message: 'Login successful.',
      token,
      user: sanitizeUser(user),
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Server error during login.', error: error.message });
  }
};

// ==========================================
// LOGOUT
// ==========================================
export const logout = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    // If the request was authenticated with a token containing a JTI, revoke it server-side
    if (req.tokenJti) {
      const expiresAt = req.tokenExp
        ? new Date(req.tokenExp * 1000).toISOString()
        : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

      const revokedToken: RevokedToken = {
        id: `rev-${uuidv4().substring(0, 8)}`,
        tokenJti: req.tokenJti,
        expiresAt,
        createdAt: new Date().toISOString(),
      };
      await db.revokeToken(revokedToken);
    }

    clearAuthCookie(res);

    res.json({ message: 'Logged out successfully.' });
  } catch (error: any) {
    res.status(500).json({ message: 'Server error during logout.', error: error.message });
  }
};

// ==========================================
// EMAIL VERIFICATION (OTP OR LINK TOKEN)
// ==========================================
export const verifyEmail = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { email, otp, token } = req.body;

    if (token && typeof token === 'string') {
      const tokenHash = hashOtpSecret(token);
      const record = await db.getOtpByTokenHash(tokenHash);
      if (
        !record ||
        (record.purpose !== 'REGISTER_VERIFY' && record.purpose !== 'JUNIOR_HR_VERIFY') ||
        record.usedAt
      ) {
        res.status(400).json({ message: 'Invalid or already used verification link.' });
        return;
      }
      if (new Date(record.expiresAt).getTime() <= Date.now()) {
        await db.markOtpUsed(record.id);
        res.status(400).json({ message: 'Verification link has expired. Please request a new one.' });
        return;
      }

      await db.markOtpVerified(record.id);
      await db.markOtpUsed(record.id);
      await db.updateUser(record.userId, {
        emailVerified: true,
        emailVerifiedAt: new Date().toISOString(),
      });

      res.json({ message: 'Email verified successfully. You may now sign in.' });
      return;
    }

    if (!email || typeof email !== 'string' || !otp || typeof otp !== 'string') {
      res.status(400).json({ message: 'Email and 6-digit verification code are required.' });
      return;
    }

    const user = await db.getUserByEmail(email.trim().toLowerCase());
    if (!user) {
      res.status(400).json({ message: 'Invalid or expired verification code.' });
      return;
    }

    if (user.emailVerified !== false) {
      res.json({ message: 'Email is already verified. You may sign in.' });
      return;
    }

    const purpose = user.companyRole === 'junior_hr' ? 'JUNIOR_HR_VERIFY' : 'REGISTER_VERIFY';
    const result = await verifyOtpForUser({
      userId: user.id,
      purpose,
      otp: otp.trim(),
      markUsedImmediately: true,
    });

    if (!result.valid) {
      res.status(result.status || 400).json({ message: result.error });
      return;
    }

    await db.updateUser(user.id, {
      emailVerified: true,
      emailVerifiedAt: new Date().toISOString(),
    });

    res.json({ message: 'Email verified successfully. You may now sign in.' });
  } catch (error: any) {
    res.status(500).json({ message: 'Server error during email verification.', error: error.message });
  }
};

export const resendVerification = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { email } = req.body;
    if (!email || typeof email !== 'string' || !EMAIL_REGEX.test(email.trim().toLowerCase())) {
      res.status(400).json({ message: 'Please provide a valid email address.' });
      return;
    }

    const genericSuccess = {
      message: 'If an unverified account exists for this email, a new verification code has been sent.',
    };

    const user = await db.getUserByEmail(email.trim().toLowerCase());
    if (!user || user.status === 'suspended' || user.emailVerified !== false) {
      res.json(genericSuccess);
      return;
    }

    const purpose = user.companyRole === 'junior_hr' ? 'JUNIOR_HR_VERIFY' : 'REGISTER_VERIFY';
    const cooldown = await checkResendCooldown(user.id, purpose);
    if (cooldown > 0) {
      res.status(429).json({
        message: `Please wait ${cooldown} seconds before requesting another verification code.`,
        retryAfterSeconds: cooldown,
      });
      return;
    }

    const { otp, token: verifyToken } = await issueOtpForUser({
      userId: user.id,
      email: user.email,
      purpose,
      expiresMinutes: OTP_EXPIRY_MINUTES,
      includeLinkToken: true,
    });

    const verifyUrl = `${config.frontendUrl}/verify-email?token=${verifyToken}&email=${encodeURIComponent(user.email)}`;
    await emailService.sendRegistrationVerificationEmail(
      user.email,
      user.name,
      otp,
      verifyUrl,
      OTP_EXPIRY_MINUTES
    );

    res.json(genericSuccess);
  } catch (error: any) {
    res.status(500).json({ message: 'Server error while resending verification code.', error: error.message });
  }
};

// ==========================================
// PASSWORD RESET: REQUEST (FORGOT PASSWORD)
// ==========================================
export const forgotPassword = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { email } = req.body;

    if (!email || typeof email !== 'string' || !EMAIL_REGEX.test(email.trim().toLowerCase())) {
      res.status(400).json({ message: 'Please provide a valid email address.' });
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    const user = await db.getUserByEmail(normalizedEmail);

    // Consistent response whether user exists or not (prevents account enumeration)
    const successResponse = {
      message: 'If an account with that email address exists, password reset instructions have been sent.',
    };

    if (!user || user.status === 'suspended') {
      res.json(successResponse);
      return;
    }

    // Invalidate any previous outstanding reset tokens for this user
    await db.invalidateUserResetTokens(user.id);

    // Generate cryptographically secure random token
    const rawResetToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawResetToken).digest('hex');

    const expiresMinutes = config.passwordResetExpiresMinutes;
    const expiresAt = new Date(Date.now() + expiresMinutes * 60 * 1000).toISOString();

    const resetTokenRecord: PasswordResetToken = {
      id: `rst-${uuidv4().substring(0, 8)}`,
      userId: user.id,
      tokenHash,
      expiresAt,
      usedAt: null,
      createdAt: new Date().toISOString(),
    };

    await db.createPasswordResetToken(resetTokenRecord);

    // Issue both link token (legacy) and 6-digit OTP
    const { otp } = await issueOtpForUser({
      userId: user.id,
      email: user.email,
      purpose: 'FORGOT_PASSWORD',
      expiresMinutes,
      includeLinkToken: false,
    });

    const resetUrl = `${config.frontendUrl}/reset-password?token=${rawResetToken}`;

    // Send actual reset email using configured SMTP provider
    await emailService.sendPasswordResetOtpEmail(user.email, user.name, otp, resetUrl, expiresMinutes);

    res.json(successResponse);
  } catch (error: any) {
    res.status(500).json({ message: 'Server error during password reset request.', error: error.message });
  }
};

// ==========================================
// PASSWORD RESET: VERIFY OTP
// ==========================================
export const verifyResetOtp = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { email, otp } = req.body;
    if (!email || typeof email !== 'string' || !otp || typeof otp !== 'string') {
      res.status(400).json({ message: 'Email and 6-digit verification code are required.' });
      return;
    }

    const user = await db.getUserByEmail(email.trim().toLowerCase());
    if (!user || user.status === 'suspended') {
      res.status(400).json({ message: 'Invalid or expired verification code.' });
      return;
    }

    const result = await verifyOtpForUser({
      userId: user.id,
      purpose: 'FORGOT_PASSWORD',
      otp: otp.trim(),
      markUsedImmediately: false,
    });

    if (!result.valid) {
      res.status(result.status || 400).json({ message: result.error });
      return;
    }

    res.json({ message: 'Verification code confirmed. You may now set a new password.', verified: true });
  } catch (error: any) {
    res.status(500).json({ message: 'Server error verifying reset code.', error: error.message });
  }
};

// ==========================================
// PASSWORD RESET: CONFIRM & CHANGE
// ==========================================
export const resetPassword = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { token, email, otp, newPassword, confirmPassword } = req.body;

    if (!newPassword || typeof newPassword !== 'string') {
      res.status(400).json({ message: 'New password is required.' });
      return;
    }

    if (confirmPassword !== undefined && newPassword !== confirmPassword) {
      res.status(400).json({ message: 'Passwords do not match.' });
      return;
    }

    // Validate password policy
    const policyResult = validatePasswordPolicy(newPassword);
    if (!policyResult.valid) {
      res.status(400).json({
        message: policyResult.errors[0] || 'Password does not meet security requirements.',
        errors: policyResult.errors,
      });
      return;
    }

    let user: User | undefined;

    if (email && otp && typeof email === 'string' && typeof otp === 'string') {
      const targetUser = await db.getUserByEmail(email.trim().toLowerCase());
      if (!targetUser) {
        res.status(400).json({ message: 'Invalid or expired password reset code.' });
        return;
      }

      const latestOtp = await db.getLatestOtpForUser(targetUser.id, 'FORGOT_PASSWORD');
      if (latestOtp && latestOtp.verifiedAt && !latestOtp.usedAt && new Date(latestOtp.expiresAt).getTime() > Date.now()) {
        const incomingHash = hashOtpSecret(otp.trim());
        if (incomingHash !== latestOtp.otpHash) {
          res.status(400).json({ message: 'Invalid or expired password reset code.' });
          return;
        }
        await db.markOtpUsed(latestOtp.id);
      } else {
        const otpRes = await verifyOtpForUser({
          userId: targetUser.id,
          purpose: 'FORGOT_PASSWORD',
          otp: otp.trim(),
          markUsedImmediately: true,
        });
        if (!otpRes.valid) {
          res.status(otpRes.status || 400).json({ message: otpRes.error });
          return;
        }
      }
      user = targetUser;
    } else {
      if (!token || typeof token !== 'string') {
        res.status(400).json({ message: 'Password reset token or email verification code is required.' });
        return;
      }

      // Hash incoming token to match database record
      const tokenHash = crypto.createHash('sha256').update(token.trim()).digest('hex');
      const resetRecord = await db.getPasswordResetTokenByHash(tokenHash);

      if (!resetRecord) {
        res.status(400).json({ message: 'Invalid or expired password reset token.' });
        return;
      }

      if (resetRecord.usedAt) {
        res.status(400).json({ message: 'This password reset token has already been used.' });
        return;
      }

      if (new Date(resetRecord.expiresAt).getTime() < Date.now()) {
        res.status(400).json({ message: 'Password reset token has expired. Please request a new one.' });
        return;
      }

      user = await db.getUserById(resetRecord.userId);
      if (!user) {
        res.status(400).json({ message: 'User associated with reset token no longer exists.' });
        return;
      }

      await db.markPasswordResetTokenUsed(resetRecord.id);
    }

    if (user.status === 'suspended') {
      res.status(403).json({ message: 'Your account has been suspended by an administrator.' });
      return;
    }

    // Invalidate all other outstanding reset tokens & OTPs for user
    await db.invalidateUserResetTokens(user.id);
    await db.invalidateUserOtps(user.id, 'FORGOT_PASSWORD');

    // Invalidate existing sessions/tokens by incrementing tokenVersion
    const nextTokenVersion = (user.tokenVersion || 1) + 1;
    const newHashedPassword = await bcrypt.hash(newPassword, 10);

    await db.updateUser(user.id, {
      password: newHashedPassword,
      tokenVersion: nextTokenVersion,
      mustChangePassword: false,
      passwordChangedAt: new Date().toISOString(),
    });

    clearAuthCookie(res);

    res.json({
      message: 'Password has been reset successfully. Please sign in with your new password.',
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Server error during password reset.', error: error.message });
  }
};

// ==========================================
// CURRENT USER PROFILE
// ==========================================
export const getMe = (req: AuthRequest, res: Response): void => {
  if (!req.user) {
    res.status(401).json({ message: 'Unauthorized' });
    return;
  }
  res.json({ user: sanitizeUser(req.user) });
};

// ==========================================
// UPDATE PROFILE
// ==========================================
export const updateProfile = async (req: AuthRequest, res: Response): Promise<void> => {
  if (!req.user) {
    res.status(401).json({ message: 'Unauthorized' });
    return;
  }

  // Prevent users from changing their own role, password, status, or tokenVersion
  const { name, title, location, phone, bio, skills, experience, education, avatarUrl, companyName } = req.body;

  if (
    (name !== undefined && (typeof name !== 'string' || !name.trim() || name.length > 150)) ||
    (skills !== undefined && (!Array.isArray(skills) || skills.some((skill: unknown) => typeof skill !== 'string'))) ||
    (experience !== undefined && !Array.isArray(experience)) ||
    (education !== undefined && !Array.isArray(education))
  ) {
    res.status(400).json({ message: 'Profile fields have invalid types or exceed supported limits.' });
    return;
  }

  const updated = await db.updateUser(req.user.id, {
    ...(name !== undefined && { name: name.trim() }),
    ...(title !== undefined && { title }),
    ...(location !== undefined && { location }),
    ...(phone !== undefined && { phone }),
    ...(bio !== undefined && { bio }),
    ...(skills !== undefined && { skills }),
    ...(experience !== undefined && { experience }),
    ...(education !== undefined && { education }),
    ...(avatarUrl && { avatarUrl }),
    ...(companyName && { companyName }),
  });

  if (!updated) {
    res.status(404).json({ message: 'User not found.' });
    return;
  }

  res.json({
    message: 'Profile updated successfully.',
    user: sanitizeUser(updated),
  });
};

// ==========================================
// AUTHENTICATED PASSWORD CHANGE (OTP-VERIFIED)
// ==========================================
export const requestChangePasswordOtp = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ message: 'Unauthorized: Authentication required.' });
      return;
    }

    const { currentPassword } = req.body;
    if (!currentPassword || typeof currentPassword !== 'string') {
      res.status(400).json({ message: 'Current password is required.' });
      return;
    }

    const userWithPassword = await db.getUserByEmail(req.user.email);
    if (!userWithPassword || !userWithPassword.password) {
      res.status(404).json({ message: 'User account not found.' });
      return;
    }

    const isMatch = await bcrypt.compare(currentPassword, userWithPassword.password);
    if (!isMatch) {
      res.status(400).json({ message: 'Incorrect current password.' });
      return;
    }

    const cooldown = await checkResendCooldown(userWithPassword.id, 'CHANGE_PASSWORD');
    if (cooldown > 0) {
      res.status(429).json({
        message: `Please wait ${cooldown} seconds before requesting another verification code.`,
        retryAfterSeconds: cooldown,
      });
      return;
    }

    const { otp } = await issueOtpForUser({
      userId: userWithPassword.id,
      email: userWithPassword.email,
      purpose: 'CHANGE_PASSWORD',
      expiresMinutes: OTP_EXPIRY_MINUTES,
      includeLinkToken: false,
    });

    await emailService.sendPasswordChangeOtpEmail(
      userWithPassword.email,
      userWithPassword.name,
      otp,
      OTP_EXPIRY_MINUTES
    );

    res.json({ message: 'Verification code sent to your registered email address.' });
  } catch (error: any) {
    res.status(500).json({ message: 'Server error requesting password change code.', error: error.message });
  }
};

export const verifyChangePasswordOtp = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ message: 'Unauthorized: Authentication required.' });
      return;
    }

    const { otp } = req.body;
    if (!otp || typeof otp !== 'string') {
      res.status(400).json({ message: '6-digit verification code is required.' });
      return;
    }

    const result = await verifyOtpForUser({
      userId: req.user.id,
      purpose: 'CHANGE_PASSWORD',
      otp: otp.trim(),
      markUsedImmediately: false,
    });

    if (!result.valid) {
      res.status(result.status || 400).json({ message: result.error });
      return;
    }

    res.json({ message: 'Email verification confirmed. You may now set your new password.', verified: true });
  } catch (error: any) {
    res.status(500).json({ message: 'Server error verifying password change code.', error: error.message });
  }
};

export const changePassword = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ message: 'Unauthorized: Authentication required.' });
      return;
    }

    const { currentPassword, newPassword, confirmPassword, otp } = req.body;

    if (!currentPassword || typeof currentPassword !== 'string') {
      res.status(400).json({ message: 'Current password is required.' });
      return;
    }

    if (!newPassword || typeof newPassword !== 'string') {
      res.status(400).json({ message: 'New password is required.' });
      return;
    }

    if (confirmPassword !== undefined && newPassword !== confirmPassword) {
      res.status(400).json({ message: 'New passwords do not match.' });
      return;
    }

    const userWithPassword = await db.getUserByEmail(req.user.email);
    if (!userWithPassword || !userWithPassword.password) {
      res.status(404).json({ message: 'User account not found.' });
      return;
    }

    const isMatch = await bcrypt.compare(currentPassword, userWithPassword.password);
    if (!isMatch) {
      res.status(400).json({ message: 'Incorrect current password.' });
      return;
    }

    // Require verified OTP (either pre-verified via verifyChangePasswordOtp or supplied inline)
    const latestOtp = await db.getLatestOtpForUser(userWithPassword.id, 'CHANGE_PASSWORD');
    if (latestOtp && latestOtp.verifiedAt && !latestOtp.usedAt && new Date(latestOtp.expiresAt).getTime() > Date.now()) {
      await db.markOtpUsed(latestOtp.id);
    } else if (otp && typeof otp === 'string') {
      const otpRes = await verifyOtpForUser({
        userId: userWithPassword.id,
        purpose: 'CHANGE_PASSWORD',
        otp: otp.trim(),
        markUsedImmediately: true,
      });
      if (!otpRes.valid) {
        res.status(otpRes.status || 400).json({ message: otpRes.error });
        return;
      }
    } else {
      res.status(403).json({
        code: 'OTP_VERIFICATION_REQUIRED',
        message: 'Email OTP verification is required before changing your password.',
      });
      return;
    }

    const policyResult = validatePasswordPolicy(newPassword);
    if (!policyResult.valid) {
      res.status(400).json({
        message: policyResult.errors[0] || 'New password does not meet security requirements.',
        errors: policyResult.errors,
      });
      return;
    }

    const newHashedPassword = await bcrypt.hash(newPassword, 10);
    const nextTokenVersion = (userWithPassword.tokenVersion || 1) + 1;

    await db.updateUser(userWithPassword.id, {
      password: newHashedPassword,
      tokenVersion: nextTokenVersion,
      mustChangePassword: false,
      passwordChangedAt: new Date().toISOString(),
    });

    await db.invalidateUserOtps(userWithPassword.id, 'CHANGE_PASSWORD');

    // Issue a fresh JWT & cookie so the active user stays signed in while old sessions are invalidated
    const jti = uuidv4();
    const newToken = jwt.sign(
      {
        id: userWithPassword.id,
        email: userWithPassword.email,
        role: userWithPassword.role,
        companyId: userWithPassword.companyId,
        companyRole: userWithPassword.companyRole,
        tokenVersion: nextTokenVersion,
        jti,
      },
      config.jwtSecret,
      { expiresIn: config.jwtExpiresIn as jwt.SignOptions['expiresIn'] }
    );
    setAuthCookie(res, newToken);

    try {
      if (userWithPassword.role === 'recruiter' && userWithPassword.companyId) {
        await db.createActivityLog({
          id: `act-${uuidv4().substring(0, 8)}`,
          companyId: userWithPassword.companyId,
          actorUserId: userWithPassword.id,
          actorName: userWithPassword.name,
          action: 'UPDATE',
          module: 'RECRUITER',
          recordId: userWithPassword.id,
          recordName: userWithPassword.name,
          oldValues: null,
          newValues: { event: 'PASSWORD_CHANGED' },
          createdAt: new Date().toISOString(),
        });
      }
    } catch (logErr) {
      console.error('Failed to log password change activity:', logErr);
    }

    res.json({
      message: 'Password changed successfully.',
      token: newToken,
      mustChangePassword: false,
    });
  } catch (error: any) {
    console.error('Error changing password:', error);
    res.status(500).json({ message: 'Server error while changing password.', error: error.message });
  }
};

// ==========================================
// RESUME UPLOAD
// ==========================================
export const uploadCandidateResume = async (req: AuthRequest, res: Response): Promise<void> => {
  if (!req.user) {
    res.status(401).json({ message: 'Unauthorized' });
    return;
  }

  if (!req.file) {
    res.status(400).json({ message: 'No resume file uploaded.' });
    return;
  }

  const relativeUrl = `/uploads/resumes/${req.file.filename}`;
  const parsedData = AzureDocumentIntelligenceService.parseResumeFile(
    req.file.originalname,
    req.user.skills,
    req.user.experience ? req.user.experience.length * 2 : 4
  );

  const currentSkills = new Set(req.user.skills || []);
  parsedData.extractedSkills.forEach((s) => currentSkills.add(s));

  const updated = await db.updateUser(req.user.id, {
    resumeUrl: relativeUrl,
    resumeOriginalName: req.file.originalname,
    parsedResumeData: parsedData,
    skills: Array.from(currentSkills),
  });

  res.json({
    message: 'Resume uploaded and analyzed via Azure AI Document Intelligence.',
    resumeUrl: relativeUrl,
    parsedData,
    user: sanitizeUser(updated!),
  });
};
