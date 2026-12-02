import mongoose from 'mongoose';
import { User } from '../models/user.model.js';

function serialize(document, includePasswordHash = false) {
  if (!document) return null;
  const user = {
    id: String(document._id),
    email: document.email,
    role: document.role,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
  };
  if (includePasswordHash) user.passwordHash = document.passwordHash;
  return user;
}

export function createUserRepository(UserModel = User) {
  return {
    async create({ email, passwordHash, role }) {
      return serialize(await UserModel.create({ email, passwordHash, role }));
    },
    async findByEmail(email, { includePasswordHash = false } = {}) {
      let query = UserModel.findOne({ email });
      if (includePasswordHash) query = query.select('+passwordHash');
      return serialize(await query, includePasswordHash);
    },
    async findById(id) {
      if (!mongoose.isValidObjectId(id)) return null;
      return serialize(await UserModel.findById(id));
    },
    async listUsers({ limit = 50, offset = 0 } = {}) {
      const users = await UserModel.find().sort({ createdAt: -1 }).skip(offset).limit(limit);
      return users.map((user) => serialize(user));
    },
    async updateRole(id, role) {
      if (!mongoose.isValidObjectId(id)) return null;
      return serialize(
        await UserModel.findByIdAndUpdate(id, { role }, { new: true, runValidators: true })
      );
    },
  };
}
