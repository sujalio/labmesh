import mongoose from 'mongoose';
import { Job } from '../models/job.model.js';
function serialize(row) {
  if (!row) return null;
  return {
    id: String(row._id ?? row.id),
    userId: row.userId,
    reservationId: row.reservationId,
    jobType: row.jobType,
    parameters: row.parameters,
    retrySafe: row.retrySafe,
    status: row.status,
    attemptCount: row.attemptCount,
    currentAttemptId: row.currentAttemptId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
export function createJobRepository(JobModel = Job) {
  return {
    async create(data) {
      return serialize(await JobModel.create(data));
    },
    async findAll({ userId, reservationId, status, limit, offset }) {
      const filter = {};
      if (userId !== undefined) filter.userId = userId;
      if (reservationId !== undefined) filter.reservationId = reservationId;
      if (status !== undefined) filter.status = status;
      const [rows, total] = await Promise.all([
        JobModel.find(filter).sort({ createdAt: -1 }).skip(offset).limit(limit),
        JobModel.countDocuments(filter),
      ]);
      return { jobs: rows.map(serialize), total, limit, offset };
    },
    async findById(id) {
      return mongoose.isValidObjectId(id) ? serialize(await JobModel.findById(id)) : null;
    },
    async updateById(id, patch) {
      return mongoose.isValidObjectId(id)
        ? serialize(await JobModel.findByIdAndUpdate(id, patch, { new: true, runValidators: true }))
        : null;
    },
    async deleteById(id) {
      return mongoose.isValidObjectId(id) && Boolean(await JobModel.findByIdAndDelete(id));
    },
  };
}
