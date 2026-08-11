import "dotenv/config";
import * as fs from "fs/promises";
import * as path from "path";
import { fileURLToPath } from "url";
import { pool } from "./pool.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function migrate() {
  const sql = await fs.readFile(path.join(__dirname, "schema.sql"), "utf-8");
  await pool.query(sql);
  console.log("[db:migrate] schema applied");
  await pool.end();
}

migrate().catch((err) => {
  console.error("[db:migrate] failed:", err);
  process.exit(1);
});
