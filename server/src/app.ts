import express from "express";
import bodyParser from "body-parser";
import accountRoutes from "./routes/admin.js";
import categoriesRoutes from "./routes/categories.js";
import { bankingEnabled, bankRouter } from "./banking/index.js";

const port = Number(process.env.PORT ?? 3200);

const app = express();

app.use(bodyParser.json());

app.use((req, res, next) => {
  // TODO Check better handling
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader(
    "Access-Control-Allow-Methods",
    "GET, POST, PUT, PATCH, DELETE"
  );
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  next();
});
app.use(accountRoutes);
app.use(categoriesRoutes);
if (bankingEnabled()) {
  app.use(bankRouter());
} else {
  console.log("[bank] disabled (BANK_PROVIDER not set)");
}

app.listen(port, () => {
  console.log(`Server running on ${port}`);
});

export default app;
