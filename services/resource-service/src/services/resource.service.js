import {
  validateCreateResourceInput,
  validateListResourcesQuery,
  validateUpdateResourceInput,
} from '../validators/resource.validator.js';
import { AppError } from '../utils/app-error.js';

function duplicateName(error) {
  if (error?.code === 11000)
    throw new AppError('RESOURCE_ALREADY_EXISTS', 'A resource with this name already exists', 409);
  throw error;
}

export function createResourceService({ resourceRepository, eventPublisher }) {
  async function publish(eventType, data) {
    try {
      await eventPublisher?.publish(eventType, data);
    } catch {}
  }
  return {
    async createResource(rawBody, actorUserId) {
      const input = validateCreateResourceInput(rawBody);
      try {
        const resource = await resourceRepository.create(input);
        await publish('RESOURCE_CREATED', {
          entityType: 'resource',
          entityId: String(resource.id),
          actorUserId: actorUserId ? String(actorUserId) : null,
          name: resource.name,
          capabilities: resource.capabilities,
          adminStatus: resource.adminStatus,
        });
        return { resource };
      } catch (error) {
        duplicateName(error);
      }
    },
    async listResources(rawQuery) {
      return resourceRepository.findAll(validateListResourcesQuery(rawQuery));
    },
    async getResourceById(id) {
      const resource = await resourceRepository.findById(id);
      if (!resource) throw new AppError('RESOURCE_NOT_FOUND', 'Resource not found', 404);
      return { resource };
    },
    async updateResource(id, rawBody, actorUserId) {
      const patch = validateUpdateResourceInput(rawBody);
      let resource;
      try {
        resource = await resourceRepository.updateById(id, patch);
      } catch (error) {
        duplicateName(error);
      }
      if (!resource) throw new AppError('RESOURCE_NOT_FOUND', 'Resource not found', 404);
      await publish('RESOURCE_UPDATED', {
        entityType: 'resource',
        entityId: String(resource.id),
        actorUserId: actorUserId ? String(actorUserId) : null,
        name: resource.name,
        capabilities: resource.capabilities,
        adminStatus: resource.adminStatus,
      });
      return { resource };
    },
    async deleteResource(id, actorUserId) {
      const existing = await resourceRepository.findById(id);
      if (!existing) throw new AppError('RESOURCE_NOT_FOUND', 'Resource not found', 404);
      if (!(await resourceRepository.deleteById(id)))
        throw new AppError('RESOURCE_NOT_FOUND', 'Resource not found', 404);
      await publish('RESOURCE_DELETED', {
        entityType: 'resource',
        entityId: String(existing.id),
        actorUserId: actorUserId ? String(actorUserId) : null,
        name: existing.name,
      });
      return { deleted: true, id };
    },
  };
}
