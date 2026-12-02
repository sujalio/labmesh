import mongoose from 'mongoose';
import { ResourceRequest } from '../models/resource-request.model.js';

function serializeRequest(request) {
  if (!request) return null;
  return {
    id: String(request._id ?? request.id),
    userId: request.userId,
    requestType: request.requestType,
    requiredCapabilities: request.requiredCapabilities,
    requestedStart: request.requestedStart,
    requestedEnd: request.requestedEnd,
    status: request.status,
    reservationId: request.reservationId,
    rejectionReason: request.rejectionReason,
    createdAt: request.createdAt,
    updatedAt: request.updatedAt,
  };
}

export function createRequestRepository(RequestModel = ResourceRequest) {
  return {
    async create(data) {
      return serializeRequest(await RequestModel.create(data));
    },
    async findAll({ userId, requestType, status, limit, offset }) {
      const filter = {};
      if (userId !== undefined) filter.userId = userId;
      if (requestType !== undefined) filter.requestType = requestType;
      if (status !== undefined) filter.status = status;
      const [documents, total] = await Promise.all([
        RequestModel.find(filter).sort({ createdAt: -1 }).skip(offset).limit(limit),
        RequestModel.countDocuments(filter),
      ]);
      return { requests: documents.map(serializeRequest), total, limit, offset };
    },
    async findById(id) {
      if (!mongoose.isValidObjectId(id)) return null;
      return serializeRequest(await RequestModel.findById(id));
    },
    async updateById(id, patch) {
      if (!mongoose.isValidObjectId(id)) return null;
      return serializeRequest(
        await RequestModel.findByIdAndUpdate(id, patch, { new: true, runValidators: true })
      );
    },
    async deleteById(id) {
      if (!mongoose.isValidObjectId(id)) return false;
      return Boolean(await RequestModel.findByIdAndDelete(id));
    },
  };
}
