import mongoose from 'mongoose';
import { Reservation } from '../models/reservation.model.js';
import { BLOCKING_RESERVATION_STATUSES } from '../constants/scheduler.js';

function serialize(row) {
  if (!row) return null;
  return {
    id: String(row._id ?? row.id),
    requestId: row.requestId,
    resourceId: row.resourceId,
    userId: row.userId,
    startTime: row.startTime,
    endTime: row.endTime,
    status: row.status,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
export function createReservationRepository(ReservationModel = Reservation) {
  return {
    async create(data) {
      return serialize(await ReservationModel.create(data));
    },
    async findAll({ userId, resourceId, requestId, status, limit, offset }) {
      const filter = {};
      if (userId !== undefined) filter.userId = userId;
      if (resourceId !== undefined) filter.resourceId = resourceId;
      if (requestId !== undefined) filter.requestId = requestId;
      if (status !== undefined) filter.status = status;
      const [rows, total] = await Promise.all([
        ReservationModel.find(filter)
          .sort({ startTime: 1, createdAt: -1 })
          .skip(offset)
          .limit(limit),
        ReservationModel.countDocuments(filter),
      ]);
      return { reservations: rows.map(serialize), total, limit, offset };
    },
    async findById(id) {
      return mongoose.isValidObjectId(id) ? serialize(await ReservationModel.findById(id)) : null;
    },
    async findConflicting({ resourceId, startTime, endTime, excludeId = null }) {
      const filter = {
        resourceId,
        status: { $in: BLOCKING_RESERVATION_STATUSES },
        startTime: { $lt: endTime },
        endTime: { $gt: startTime },
      };
      if (excludeId && mongoose.isValidObjectId(excludeId)) filter._id = { $ne: excludeId };
      return (await ReservationModel.find(filter)).map(serialize);
    },
    async updateById(id, patch) {
      return mongoose.isValidObjectId(id)
        ? serialize(
            await ReservationModel.findByIdAndUpdate(id, patch, { new: true, runValidators: true })
          )
        : null;
    },
    async deleteById(id) {
      return mongoose.isValidObjectId(id) && Boolean(await ReservationModel.findByIdAndDelete(id));
    },
  };
}
