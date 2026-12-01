import mongoose from 'mongoose';

const resourceRequestSchema = new mongoose.Schema(
  {
    userId: {
      type: String,
      required: true,
    },
    requestType: {
      type: String,
      enum: ['RESERVATION', 'JOB'],
      required: true,
    },
    requiredCapabilities: {
      type: [String],
      default: [],
    },
    requestedStart: {
      type: Date,
      required: true,
    },
    requestedEnd: {
      type: Date,
      required: true,
    },
    status: {
      type: String,
      enum: ['SUBMITTED', 'PENDING_SCHEDULING', 'SCHEDULED', 'REJECTED', 'CANCELLED'],
      default: 'SUBMITTED',
      required: true,
    },
    reservationId: {
      type: String,
      default: null,
    },
    rejectionReason: {
      type: String,
      default: null,
    },
  },
  {
    collection: 'resource_requests',
    timestamps: true,
  }
);

resourceRequestSchema.index({ userId: 1, createdAt: -1 });
resourceRequestSchema.index({ status: 1, requestedStart: 1 });

export const ResourceRequest = mongoose.model('ResourceRequest', resourceRequestSchema);
