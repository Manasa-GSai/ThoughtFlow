import "dotenv/config";
import { createApp } from "./app";
import { getPool } from "./database/config/connection";
import { createCaptureRouter } from "./thoughts/capture.router";
import { createThoughtsRouter } from "./thoughts/thoughts.router";
import { createCategoriesRouter } from "./categories/categories.router";
import { createActionItemsRouter } from "./action-items/action-items.router";
import { createS3StorageClient } from "./storage/client";
import { createClaudeClient } from "./categorization/claude.client";
import { createCategorizationRouter } from "./categorization/categorization.router";
import { createCircuitBreaker } from "./transcription/circuit-breaker";

const PORT = parseInt(process.env.PORT ?? "3000", 10);

async function main() {
  const { app, logger, requireAuth } = createApp();
  const db = getPool();

  const storage = createS3StorageClient();
  const claude = createClaudeClient(process.env.ANTHROPIC_API_KEY);
  const claudeBreaker = createCircuitBreaker({ failureThreshold: 5, recoveryTimeMs: 60_000 });

  app.use("/api/thoughts/capture", requireAuth, createCaptureRouter(db, storage));
  app.use("/api/thoughts", requireAuth, createThoughtsRouter(db));
  app.use("/api/categories", requireAuth, createCategoriesRouter(db));
  app.use("/api/action-items", requireAuth, createActionItemsRouter(db));
  app.use("/api/categorization", requireAuth, createCategorizationRouter(db, claude, claudeBreaker));

  const server = app.listen(PORT, () => {
    logger.info("server_started", { port: PORT, env: process.env.NODE_ENV ?? "development" });
    console.log(`\n🚀  ThoughtFlow API listening on http://localhost:${PORT}\n`);
  });

  const shutdown = async (signal: string) => {
    logger.info("shutdown_signal", { signal });
    server.close(async () => {
      await db.end();
      logger.info("shutdown_complete");
      process.exit(0);
    });
  };

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

main().catch((err) => {
  console.error("Fatal startup error:", err);
  process.exit(1);
});
