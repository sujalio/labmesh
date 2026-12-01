import mongoose from 'mongoose';

const jobSchema = new mongoose.Schema(
  {
    userId: {
      type: String,
      required: true,
    },
    reservationId: {
      type: String,
      required: true,
    },
    jobType: {
      type: String,
      required: true,
      trim: true,
    },
    parameters: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    retrySafe: {
      type: Boolean,
      default: false,
      required: true,
    },
    status: {
      type: String,
      enum: [
        'SUBMITTED',
        'QUEUED',
        'RUNNING',
        'CANCELLING',
        'COMPLETED',
        'FAILED',
        'CANCELLED',
        'UNCERTAIN',
      ],
      default: 'SUBMITTED',
      required: true,
    },
    attemptCount: {
      type: Number,
      default: 0,
      min: 0,
      required: true,
    },
    currentAttemptId: {
      type: String,
      default: null,
    },
  },
  {
    collection: 'jobs',
    timestamps: true,
  }
);

jobSchema.index({ userId: 1, createdAt: -1 });
jobSchema.index({ status: 1, updatedAt: -1 });
jobSchema.index({ reservationId: 1 });

export const Job = mongoose.model('Job', jobSchema);
