import { describe, it, expect } from 'vitest';
import { evaluatePasswordStrength } from './passwordStrength';

describe('Password Strength Validation', () => {
  it('should classify an empty password as Weak', () => {
    const result = evaluatePasswordStrength('');

    expect(result.label).toBe('Weak');
    expect(result.score).toBe(0);
    expect(result.isValid).toBe(false);
  });

  it('should reject a password shorter than 12 characters', () => {
    const result = evaluatePasswordStrength('Abc123!');

    expect(result.isValid).toBe(false);
    expect(result.requirements[0].met).toBe(false);
  });

  it('should detect a missing uppercase letter', () => {
    const result = evaluatePasswordStrength('talenthub2026!');

    expect(result.requirements.find(r => r.id === 'uppercase')?.met).toBe(false);
    expect(result.isValid).toBe(false);
  });

  it('should detect a missing lowercase letter', () => {
    const result = evaluatePasswordStrength('TALENTHUB2026!');

    expect(result.requirements.find(r => r.id === 'lowercase')?.met).toBe(false);
    expect(result.isValid).toBe(false);
  });

  it('should detect a missing number', () => {
    const result = evaluatePasswordStrength('TalentHubStrong!');

    expect(result.requirements.find(r => r.id === 'number')?.met).toBe(false);
    expect(result.isValid).toBe(false);
  });

  it('should detect a missing special character', () => {
    const result = evaluatePasswordStrength('TalentHub2026');

    expect(result.requirements.find(r => r.id === 'special')?.met).toBe(false);
    expect(result.isValid).toBe(false);
  });

  it('should classify a valid password as Strong', () => {
    const result = evaluatePasswordStrength('TalentHub2026!');

    expect(result.label).toBe('Strong');
    expect(result.score).toBe(4);
    expect(result.isValid).toBe(true);
    expect(result.requirements.every(r => r.met)).toBe(true);
  });
});
