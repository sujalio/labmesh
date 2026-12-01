import mongoose from 'mongoose';

const resourceSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    capabilities: {
      type: [String],
      default: [],
    },
    adminStatus: {
      type: String,
      enum: ['enabled', 'disabled'],
      default: 'enabled',
      required: true,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  {
    collection: 'resources',
    timestamps: true,
  }
);

resourceSchema.index({ adminStatus: 1 });
resourceSchema.index({ capabilities: 1 });

export const Resource = mongoose.model('Resource', resourceSchema);
