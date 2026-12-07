import mongoose from 'mongoose';

const orderLineSchema = new mongoose.Schema({
  menuItem: { type: mongoose.Schema.Types.ObjectId, ref: 'MenuItem', required: true },
  // Name and price are copied at order time, so a later menu change never rewrites an old ticket
  name: { type: String, required: true },
  price: { type: Number, required: true, min: 0 },
  qty: {
    type: Number,
    required: true,
    min: [1, 'Each dish needs a quantity of at least 1.'],
    max: [20, 'Please order at most 20 of one dish.']
  },
  // e.g. "no chilli", "sauce on the side"
  note: { type: String, trim: true, maxlength: [80, 'Keep each dish note under 80 characters.'] }
}, { _id: false });

const orderSchema = new mongoose.Schema({
  ticketNo: { type: Number, required: true, unique: true },
  table: {
    type: Number,
    required: [true, 'Enter your table number.'],
    min: [1, 'Table numbers start at 1.'],
    max: [40, 'We only have tables 1 to 40.']
  },
  guests: {
    type: Number,
    required: [true, 'How many guests are at the table?'],
    min: [1, 'At least 1 guest.'],
    max: [12, 'For more than 12 guests, please ask a server.']
  },
  items: {
    type: [orderLineSchema],
    validate: { validator: v => Array.isArray(v) && v.length > 0, message: 'Add at least one dish.' }
  },
  total: { type: Number, min: 0 },
  // A note from the table to the kitchen, e.g. "birthday, candle on the cheesecake"
  note: { type: String, trim: true, maxlength: [200, 'Keep the note under 200 characters.'] },
  // Set by the server when the note mentions an allergy, so the kitchen cannot miss it
  allergyFlag: { type: Boolean, default: false },
  status: { type: String, enum: ['new', 'cooking', 'ready', 'served'], default: 'new' }
}, { timestamps: true });

// The kitchen asks for open tickets by status; "Popular tonight" looks at the last 24 hours
orderSchema.index({ status: 1, createdAt: 1 });
orderSchema.index({ createdAt: -1 });

export default mongoose.models.Order || mongoose.model('Order', orderSchema, 'orders');
