import mongoose from 'mongoose';
import { Resource } from '../models/resource.model.js';

function serializeResource(resource) {
  if (!resource) return null;
  return {
    id: String(resource._id ?? resource.id),
    name: resource.name,
    capabilities: resource.capabilities,
    adminStatus: resource.adminStatus,
    metadata: resource.metadata,
    createdAt: resource.createdAt,
    updatedAt: resource.updatedAt,
  };
}

export function createResourceRepository(ResourceModel = Resource) {
  return {
    async create(data) {
      return serializeResource(await ResourceModel.create(data));
    },
    async findAll({ adminStatus, capability, limit, offset }) {
      const filter = {};
      if (adminStatus !== undefined) filter.adminStatus = adminStatus;
      if (capability !== undefined) filter.capabilities = capability;
      const [documents, total] = await Promise.all([
        ResourceModel.find(filter).sort({ createdAt: -1, _id: -1 }).skip(offset).limit(limit),
        ResourceModel.countDocuments(filter),
      ]);
      return { resources: documents.map(serializeResource), total, limit, offset };
    },
    async findById(id) {
      if (!mongoose.isValidObjectId(id)) return null;
      return serializeResource(await ResourceModel.findById(id));
    },
    async updateById(id, patch) {
      if (!mongoose.isValidObjectId(id)) return null;
      return serializeResource(
        await ResourceModel.findByIdAndUpdate(id, patch, { new: true, runValidators: true })
      );
    },
    async deleteById(id) {
      if (!mongoose.isValidObjectId(id)) return false;
      return Boolean(await ResourceModel.findByIdAndDelete(id));
    },
  };
}
