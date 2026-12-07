import mongoose from 'mongoose';

// Every AI call is recorded, so the process document can show what the model saw,
// what it answered, what the server rejected and how long it took.
const aiLogSchema = new mongoose.Schema({
  kind: { type: String, required: true, enum: ['rate', 'note', 'nudge'] },
  menuItem: { type: mongoose.Schema.Types.ObjectId, ref: 'MenuItem' },
  model: String,
  input: mongoose.Schema.Types.Mixed,
  output: mongoose.Schema.Types.Mixed,
  rejected: [String],
  ok: { type: Boolean, default: true },
  error: String,
  ms: Number
}, { timestamps: true });

// The kitchen panel and the per-minute AI budget both look at the newest entries
aiLogSchema.index({ createdAt: -1 });

export default mongoose.models.AiLog || mongoose.model('AiLog', aiLogSchema, 'ai_logs');
