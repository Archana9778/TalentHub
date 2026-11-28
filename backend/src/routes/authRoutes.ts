import { Router } from 'express';
import {
  register,
  login,
  logout,
  verifyEmail,
  resendVerification,
  forgotPassword,
  verifyResetOtp,
  resetPassword,
  getMe,
  updateProfile,
  requestChangePasswordOtp,
  verifyChangePasswordOtp,
  changePassword,
  uploadCandidateResume,
} from '../controllers/authController';
import { authenticateToken } from '../middleware/auth';
import { uploadResume } from '../middleware/upload';
import {
  loginRateLimiter,
  registerRateLimiter,
  passwordResetRateLimiter,
  otpRateLimiter,
} from '../middleware/rateLimiter';

const router = Router();

// Authentication lifecycle
router.post('/register', registerRateLimiter, register);
router.post('/login', loginRateLimiter, login);
router.post('/logout', authenticateToken, logout);
router.post('/verify-email', otpRateLimiter, verifyEmail);
router.post('/resend-verification', otpRateLimiter, resendVerification);

// Password recovery workflow
router.post('/forgot-password', passwordResetRateLimiter, forgotPassword);
router.post('/verify-reset-otp', otpRateLimiter, verifyResetOtp);
router.post('/reset-password', passwordResetRateLimiter, resetPassword);

// Profile and session
router.get('/me', authenticateToken, getMe);
router.put('/profile', authenticateToken, updateProfile);
router.post('/change-password/request-otp', authenticateToken, otpRateLimiter, requestChangePasswordOtp);
router.post('/change-password/verify-otp', authenticateToken, otpRateLimiter, verifyChangePasswordOtp);
router.post('/change-password', authenticateToken, changePassword);
router.post('/resume', authenticateToken, uploadResume.single('resume'), uploadCandidateResume);

export default router;
