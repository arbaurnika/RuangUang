import { createServer } from "node:http";
import { createApp } from "./app.js";
import { config } from "./config.js";
import { openDatabase } from "./database.js";

let server;
let database;

try {
  database = await openDatabase();
  const app = createApp({
    database,
    sessionSecret: config.sessionSecret,
    production: config.production
  });
  server = createServer(app);
  server.listen(config.port, config.host, () => {
    console.log(`RuangUang API berjalan di http://${config.host}:${config.port}`);
  });
} catch (error) {
  console.error("Gagal menjalankan backend:", error);
  process.exitCode = 1;
  if (database) await database.close();
}

async function shutdown() {
  if (server) {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
  if (database) await database.close();
}

process.once("SIGINT", () => shutdown().catch((error) => {
  console.error("Gagal menutup backend dengan baik:", error);
  process.exitCode = 1;
}));
process.once("SIGTERM", () => shutdown().catch((error) => {
  console.error("Gagal menutup backend dengan baik:", error);
  process.exitCode = 1;
}));
