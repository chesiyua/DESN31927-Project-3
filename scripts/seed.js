// Builds tonight's menu in MongoDB, then asks the AI to rate each dish once.
// Run on your own computer (no 10 second limit here):
//   npm run seed      add new dishes, rate the ones without a rating
//   npm run rerate    rate every dish again
import mongoose from 'mongoose';
import { connect } from '../server/db.js';
import MenuItem from '../server/models/MenuItem.js';
import AiLog from '../server/models/AiLog.js';
import { MENU } from '../server/menu-config.js';
import { lookupMeal, toMenuItem } from '../server/mealdb.js';
import { rateDish, MODEL } from '../server/ai.js';

const rerate = process.argv.includes('--rerate');
const wait = ms => new Promise(r => setTimeout(r, ms));

await connect();
console.log('Connected to MongoDB.\n1. Fetching dishes from TheMealDB');

for (const { mealDbId, price } of MENU) {
  try {
    const data = toMenuItem(await lookupMeal(mealDbId), price);
    await MenuItem.findOneAndUpdate({ mealDbId }, { $set: data }, { upsert: true, returnDocument: 'after', runValidators: true });
    console.log(`   ✓ ${data.name} (${data.course}, $${price})`);
  } catch (err) {
    console.log(`   ✗ ${mealDbId}: ${err.message}`);
  }
}

const toRate = await MenuItem.find(rerate ? {} : { ratedAt: null });
console.log(`\n2. Asking ${MODEL()} to rate ${toRate.length} dish(es)`);

for (const item of toRate) {
  const started = Date.now();
  try {
    const { rating, diet, why } = await rateDish(item);
    item.rating = rating;
    item.diet = diet;
    item.ratingWhy = why;
    item.ratedAt = new Date();
    await item.save();
    await AiLog.create({ kind: 'rate', menuItem: item._id, model: MODEL(), input: { ingredients: item.ingredients }, output: { rating, diet, why }, ms: Date.now() - started });
    console.log(`   ✓ ${item.name}: P${rating.protein} V${rating.vegetables} C${rating.carbs} R${rating.richness}, ${diet}`);
  } catch (err) {
    await AiLog.create({ kind: 'rate', menuItem: item._id, model: MODEL(), ok: false, error: err.message, ms: Date.now() - started });
    console.log(`   ✗ ${item.name}: ${err.message}`);
  }
  await wait(1500); // stay well inside the free tier's rate limit
}

await mongoose.disconnect();
console.log('\nDone.');
