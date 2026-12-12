import { resolve } from "node:path";
import { config } from "dotenv";
import { createApp } from "./app.js";
import { createDatabase } from "./database.js";

config({ path: resolve(process.cwd(), "../.env") });

const port = Number(process.env.PORT ?? 4000);
const db = createDatabase();
const app = createApp(db);
const server = app.listen(port, () => {
  console.log(`Ticket booking API listening on http://localhost:${port}`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    server.close(() => {
      db.close();
      process.exit(0);
    });
  });
}
