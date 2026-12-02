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

export function createResourceService({ resourceRepository }) {
  return {
    async createResource(rawBody) {
      const input = validateCreateResourceInput(rawBody);
      try {
        return { resource: await resourceRepository.create(input) };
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
    async updateResource(id, rawBody) {
      const patch = validateUpdateResourceInput(rawBody);
      let resource;
      try {
        resource = await resourceRepository.updateById(id, patch);
      } catch (error) {
        duplicateName(error);
      }
      if (!resource) throw new AppError('RESOURCE_NOT_FOUND', 'Resource not found', 404);
      return { resource };
    },
    async deleteResource(id) {
      if (!(await resourceRepository.deleteById(id)))
        throw new AppError('RESOURCE_NOT_FOUND', 'Resource not found', 404);
      return { deleted: true, id };
    },
  };
}
