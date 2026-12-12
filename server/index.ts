import { createServer } from "node:http";
import { createApp } from "./app.js";
import { config } from "./config.js";
import { openDatabase } from "./database.js";

import type { Server } from "node:http";
import type { PGlite } from "@electric-sql/pglite";

let server: Server | undefined;
let database: PGlite | undefined;

try {
  database = await openDatabase();
  const app = createApp({
    database,
    sessionSecret: config.sessionSecret,
    production: config.production
  });
  const activeServer = createServer(app);
  server = activeServer;
  activeServer.listen(config.port, config.host, () => {
    console.log(`RuangUang API berjalan di http://${config.host}:${config.port}`);
  });
} catch (error) {
  console.error("Gagal menjalankan backend:", error);
  process.exitCode = 1;
  if (database) await database.close();
}

async function shutdown() {
  const activeServer = server;
  if (activeServer) {
    await new Promise<void>((resolve, reject) => {
      activeServer.close((error) => error ? reject(error) : resolve());
    });
  }
  const activeDatabase = database;
  if (activeDatabase) await activeDatabase.close();
}

process.once("SIGINT", () => shutdown().catch((error) => {
  console.error("Gagal menutup backend dengan baik:", error);
  process.exitCode = 1;
}));
process.once("SIGTERM", () => shutdown().catch((error) => {
  console.error("Gagal menutup backend dengan baik:", error);
  process.exitCode = 1;
}));
