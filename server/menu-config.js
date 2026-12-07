// The restaurant's own data: which TheMealDB dishes are on tonight's menu and what they cost.
// TheMealDB has no prices, so prices live here and are saved with each MenuItem in MongoDB.
export const MENU = [
  // Starters
  { mealDbId: '52841', price: 8 },  // Creamy Tomato Soup
  { mealDbId: '53173', price: 7 },  // Quick gazpacho
  { mealDbId: '52840', price: 11 }, // Clam chowder
  // Mains
  { mealDbId: '52771', price: 16 }, // Spicy Arrabiata Penne
  { mealDbId: '52772', price: 19 }, // Teriyaki Chicken Casserole
  { mealDbId: '52773', price: 24 }, // Honey Teriyaki Salmon
  { mealDbId: '52785', price: 15 }, // Dal fry
  { mealDbId: '52874', price: 22 }, // Beef and Mustard Pie
  { mealDbId: '52807', price: 15 }, // Baingan Bharta
  // Sides
  { mealDbId: '53269', price: 6 },  // Hummus
  { mealDbId: '53378', price: 6 },  // Sesame Cucumber Salad
  { mealDbId: '52914', price: 7 },  // Boulangère Potatoes
  // Desserts
  { mealDbId: '52853', price: 9 },  // Chocolate Avocado Mousse
  { mealDbId: '52893', price: 9 },  // Apple & Blackberry Crumble
  { mealDbId: '52858', price: 10 }  // New York cheesecake
];
