import mongoose from 'mongoose';

// One AI rating: 0 = little or none, 1 = some, 2 = a lot
const level = { type: Number, min: 0, max: 2 };

const menuItemSchema = new mongoose.Schema({
  // From TheMealDB
  mealDbId: { type: String, required: true, unique: true },
  name: { type: String, required: true, trim: true },
  course: { type: String, required: true, enum: ['starter', 'main', 'side', 'dessert'] },
  category: String,
  area: String,
  thumb: String,
  ingredients: [{ _id: false, name: String, measure: String }],
  instructions: String,
  tags: [String],
  youtube: String,
  source: String,

  // The restaurant's own data
  price: { type: Number, required: true, min: [0, 'Price cannot be negative.'] },
  available: { type: Boolean, default: true },

  // Written by the AI once, from the ingredient list (see scripts/seed.js)
  rating: {
    protein: level,
    vegetables: level,
    carbs: level,
    richness: level
  },
  // A few words for each rating, so diners can see why the AI decided it
  ratingWhy: {
    protein: { type: String, maxlength: 80 },
    vegetables: { type: String, maxlength: 80 },
    carbs: { type: String, maxlength: 80 },
    richness: { type: String, maxlength: 80 }
  },
  diet: { type: String, enum: ['vegan', 'vegetarian', 'none'] },
  ratedAt: Date
}, { timestamps: true });

export default mongoose.models.MenuItem || mongoose.model('MenuItem', menuItemSchema, 'menu_items');
