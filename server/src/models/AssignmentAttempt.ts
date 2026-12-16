import { Schema, model } from 'mongoose';

const answerSchema = new Schema(
  {
    questionId: { type: String, required: true },
    selectedOptionIds: { type: [String], default: [] },
    statementAnswers: { type: Schema.Types.Mixed, default: {} },
    shortAnswer: { type: String, default: '' },
    flagged: { type: Boolean, default: false },
    updatedAt: { type: Date, default: Date.now },
  },
  { _id: false },
);

const questionResultSchema = new Schema(
  {
    questionId: { type: String, required: true },
    isCorrect: { type: Boolean, required: true },
    earnedPoints: { type: Number, required: true },
    maxPoints: { type: Number, required: true },
    status: {
      type: String,
      enum: ['correct', 'partial', 'incorrect', 'unanswered'],
      required: true,
    },
  },
  { _id: false },
);

const schema = new Schema(
  {
    assignmentId: { type: Schema.Types.ObjectId, ref: 'Assignment', required: true, index: true },
    assignmentVersion: { type: Number, required: true, default: 1 },
    studentId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    courseId: { type: Schema.Types.ObjectId, ref: 'Classroom', required: true, index: true },
    attemptNumber: { type: Number, required: true, min: 1 },
    answers: { type: [answerSchema], default: [] },
    questionSnapshot: { type: [Schema.Types.Mixed], default: [] },
    gradingPolicySnapshot: { type: Schema.Types.Mixed, default: {} },
    startedAt: { type: Date, default: Date.now },
    submittedAt: { type: Date, default: null },
    score: { type: Number, default: 0 },
    maxScore: { type: Number, default: 0 },
    scoreOn10: { type: Number, default: 0 },
    correctCount: { type: Number, default: 0 },
    incorrectCount: { type: Number, default: 0 },
    unansweredCount: { type: Number, default: 0 },
    durationSeconds: { type: Number, default: 0 },
    questionResults: { type: [questionResultSchema], default: [] },
    status: {
      type: String,
      enum: ['in_progress', 'submitted', 'graded'],
      default: 'in_progress',
      index: true,
    },
  },
  { timestamps: true },
);

schema.index({ assignmentId: 1, studentId: 1, attemptNumber: 1 }, { unique: true });
schema.index({ assignmentId: 1, studentId: 1, status: 1 });
schema.index({ courseId: 1, studentId: 1 });

export const AssignmentAttempt = model('AssignmentAttempt', schema);
