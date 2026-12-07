// TheMealDB (https://www.themealdb.com/api.php). Test key "1" is for development and education.
const BASE = 'https://www.themealdb.com/api/json/v1/1';

export async function lookupMeal(mealDbId) {
  const res = await fetch(`${BASE}/lookup.php?i=${encodeURIComponent(mealDbId)}`);
  if (!res.ok) throw new Error(`TheMealDB answered ${res.status} for meal ${mealDbId}`);
  const data = await res.json();
  const meal = data?.meals?.[0];
  if (!meal) throw new Error(`TheMealDB has no meal ${mealDbId}`);
  return meal;
}

// TheMealDB categories are things like Beef, Seafood, Starter, Side, Dessert.
// Anything that is not a starter, side or dessert is served as a main.
export function courseFor(category) {
  const c = String(category || '').toLowerCase();
  if (c === 'starter') return 'starter';
  if (c === 'side') return 'side';
  if (c === 'dessert') return 'dessert';
  return 'main';
}

// Turn TheMealDB's flat strIngredient1..20 / strMeasure1..20 fields into a MenuItem shape.
export function toMenuItem(meal, price) {
  const ingredients = [];
  for (let i = 1; i <= 20; i++) {
    const name = (meal[`strIngredient${i}`] || '').trim();
    if (!name) continue;
    ingredients.push({ name, measure: (meal[`strMeasure${i}`] || '').trim() });
  }
  return {
    mealDbId: String(meal.idMeal),
    name: meal.strMeal,
    course: courseFor(meal.strCategory),
    category: meal.strCategory,
    area: meal.strArea,
    thumb: meal.strMealThumb,
    ingredients,
    instructions: (meal.strInstructions || '').trim(),
    tags: String(meal.strTags || '').split(',').map(t => t.trim()).filter(Boolean),
    youtube: meal.strYoutube || '',
    source: meal.strSource || '',
    price
  };
}
