import fs from 'node:fs';
import mongoose from 'mongoose';
import { User } from '../models/user.model.js';
import { ROLES } from '../constants/roles.js';
import { validateSignupInput } from '../validators/auth.validator.js';
import { hashPassword } from '../utils/password.js';

if (fs.existsSync('.env')) {
  try {
    process.loadEnvFile('.env');
  } catch {
    /* Compose supplies the environment. */
  }
}

async function main() {
  const uri = process.env.MONGODB_URI;
  const emailInput = process.env.SEED_ADMIN_EMAIL;
  const passwordInput = process.env.SEED_ADMIN_PASSWORD;
  if (!uri || !emailInput || !passwordInput)
    throw new Error('MONGODB_URI, SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD are required');
  const { email, password } = validateSignupInput({ email: emailInput, password: passwordInput });
  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
    const existing = await User.findOne({ email });
    if (existing) {
      if (existing.role !== ROLES.ADMIN)
        throw new Error('Account already exists with non-admin role; promote via admin API');
      console.log(JSON.stringify({ event: 'admin_already_exists', email }));
      return;
    }
    try {
      await User.create({ email, passwordHash: await hashPassword(password), role: ROLES.ADMIN });
      console.log(JSON.stringify({ event: 'admin_seeded', email }));
    } catch (error) {
      if (error.code === 11000) {
        const raced = await User.findOne({ email });
        if (raced?.role === ROLES.ADMIN) {
          console.log(JSON.stringify({ event: 'admin_already_exists', email }));
          return;
        }
      }
      throw error;
    }
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((error) => {
  const reason =
    error.message === 'Account already exists with non-admin role; promote via admin API'
      ? error.message
      : 'Admin seed failed; check configuration and database availability';
  console.error(JSON.stringify({ event: 'admin_seed_failed', reason }));
  process.exitCode = 1;
});
