import dotenv from "dotenv";
import { fileURLToPath } from "node:url";

dotenv.config({ path: fileURLToPath(new URL(".env", import.meta.url)) });

const { default: app } = await import("./src/app.js");
const { default: connectDB } = await import("./config/notes.database.js");
const { connectRedis } = await import("./config/redis.js");

const port = process.env.PORT || 3000;

try {
  await connectDB();
  // Redis is optional at startup; the API falls back to local rate limits and
  // uncached database reads until Redis becomes available.
  void connectRedis();
  app.listen(port, () => {
    console.log(JSON.stringify({ level: "info", event: "server_started", port }));
  });
} catch (error) {
  console.error(JSON.stringify({ level: "error", event: "server_startup_failed", message: error.message }));
  process.exitCode = 1;
}
