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
    console.log(`Server is running on port ${port}`);
  });
} catch (error) {
  console.error("Server startup failed:", error.message);
  process.exitCode = 1;
}
