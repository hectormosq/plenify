export const CATEGORIES = {
  Rent: "#8D6E63",
  Groceries: "#43A047",
  Restaurants: "#66BB6A",
  Car: "#3949AB",
  Repairs: "#F4511E",
  Mortgage: "#5D4037",
};

export const TRANSACTIONS: {
  date: string;
  description: string;
  category: keyof typeof CATEGORIES;
  amount: number;
}[] = [
  { date: "12 Dec", description: "Corner market", category: "Groceries", amount: -42.1 },
  { date: "11 Dec", description: "Noodle bar", category: "Restaurants", amount: -18.5 },
  { date: "10 Dec", description: "Flat rent", category: "Rent", amount: -850 },
  { date: "8 Dec", description: "Fuel", category: "Car", amount: -61.35 },
  { date: "5 Dec", description: "Plumber refund", category: "Repairs", amount: 120 },
  { date: "1 Dec", description: "Mortgage", category: "Mortgage", amount: -340.5 },
];
