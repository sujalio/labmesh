import { VALID_ROLES } from '../constants/roles.js';
import { AppError } from '../utils/app-error.js';

const plainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const fail = (details) => {
  throw new AppError('VALIDATION_ERROR', 'Validation failed', 400, details);
};

function emailFrom(body, details) {
  if (typeof body.email !== 'string') {
    details.push({ field: 'email', message: 'Valid email required' });
    return '';
  }
  const email = body.email.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    details.push({ field: 'email', message: 'Valid email required' });
  return email;
}

export function validateSignupInput(body) {
  if (!plainObject(body)) fail([{ field: 'body', message: 'Object required' }]);
  const details = [];
  const email = emailFrom(body, details);
  const password = body.password;
  if (
    typeof password !== 'string' ||
    password.length < 8 ||
    password.length > 128 ||
    !/[A-Za-z]/.test(password) ||
    !/\d/.test(password)
  )
    details.push({
      field: 'password',
      message: 'Password must be 8-128 characters with a letter and number',
    });
  if (details.length) fail(details);
  return { email, password };
}

export function validateLoginInput(body) {
  if (!plainObject(body)) fail([{ field: 'body', message: 'Object required' }]);
  const details = [];
  const email = emailFrom(body, details);
  const password = body.password;
  if (typeof password !== 'string' || password.length === 0 || password.length > 128)
    details.push({ field: 'password', message: 'Password required' });
  if (details.length) fail(details);
  return { email, password };
}

export function validateRoleUpdateInput(body) {
  if (!plainObject(body) || !VALID_ROLES.includes(body.role))
    fail([{ field: 'role', message: 'Role must be user or admin' }]);
  return { role: body.role };
}
