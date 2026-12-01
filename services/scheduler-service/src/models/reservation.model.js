import mongoose from 'mongoose';

const reservationSchema = new mongoose.Schema(
  {
    requestId: {
      type: String,
      required: true,
      unique: true,
    },
    resourceId: {
      type: String,
      required: true,
    },
    userId: {
      type: String,
      required: true,
    },
    startTime: {
      type: Date,
      required: true,
    },
    endTime: {
      type: Date,
      required: true,
    },
    status: {
      type: String,
      enum: ['CONFIRMED', 'ACTIVE', 'COMPLETED', 'CANCELLED'],
      default: 'CONFIRMED',
      required: true,
    },
  },
  {
    collection: 'reservations',
    timestamps: true,
  }
);

reservationSchema.index({ resourceId: 1, status: 1, startTime: 1, endTime: 1 });
reservationSchema.index({ userId: 1, startTime: -1 });

export const Reservation = mongoose.model('Reservation', reservationSchema);
