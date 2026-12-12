import "dotenv/config";
import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const secretPath = path.resolve(".data/session-secret");

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && "code" in error;
}

async function getSessionSecret(): Promise<string> {
  if (process.env.SESSION_SECRET) {
    if (process.env.SESSION_SECRET.length < 32) {
      throw new Error("SESSION_SECRET harus memiliki minimal 32 karakter.");
    }
    return process.env.SESSION_SECRET;
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error("SESSION_SECRET wajib disetel pada environment production.");
  }

  await mkdir(path.dirname(secretPath), { recursive: true });
  try {
    return (await readFile(secretPath, "utf8")).trim();
  } catch (error) {
    if (!isNodeError(error) || error.code !== "ENOENT") throw error;
  }

  const secret = randomBytes(48).toString("base64url");
  try {
    await writeFile(secretPath, secret, { flag: "wx", mode: 0o600 });
    return secret;
  } catch (error) {
    if (!isNodeError(error) || error.code !== "EEXIST") throw error;
    return (await readFile(secretPath, "utf8")).trim();
  }
}

interface AppConfig {
  host: string;
  port: number;
  production: boolean;
  sessionSecret: string;
}

export const config: AppConfig = {
  host: process.env.API_HOST || (process.env.NODE_ENV === "production" ? "0.0.0.0" : "127.0.0.1"),
  port: Number(process.env.PORT || process.env.API_PORT || 3001),
  production: process.env.NODE_ENV === "production",
  sessionSecret: await getSessionSecret()
};
