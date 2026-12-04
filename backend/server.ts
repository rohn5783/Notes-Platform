import dotenv from "dotenv";
import { resolve } from "node:path";

dotenv.config({ path: resolve(process.cwd(), ".env") });

const { default: app } = await import("./src/app.js");
const { default: connectDB } = await import("./src/config/notes.database.js");
const { connectValkey } = await import("./src/config/valkey.js");

const port = Number(process.env.PORT || 3000);

try {
  await connectDB();
  console.log(JSON.stringify({
    level: "info",
    event: "mongodb_connected",
    message: "MongoDB connected successfully",
  }));
  // Valkey is optional at startup; the API falls back to local rate limits and
  // uncached database reads until Valkey becomes available.
  void connectValkey();
  await app.listen({ port, host: "0.0.0.0" });
  console.log(JSON.stringify({
    level: "info",
    event: "server_started",
    message: "Server started successfully",
    port,
  }));
} catch (error) {
  console.error(JSON.stringify({ level: "error", event: "server_startup_failed", message: error instanceof Error ? error.message : String(error) }));
  process.exitCode = 1;
}
