import "dotenv/config";
import { createApp } from "./app";
import { PgUserStore } from "./auth/pg-user-store";
import { getPool } from "./database/config/connection";
import { createCaptureRouter } from "./thoughts/capture.router";
import { createCategorizationService } from "./categorization/categorization.service";
import { createThoughtsRouter } from "./thoughts/thoughts.router";
import { createCategoriesRouter } from "./categories/categories.router";
import { createActionItemsRouter } from "./action-items/action-items.router";
import { createS3StorageClient } from "./storage/client";
import { createClaudeClient } from "./categorization/claude.client";
import { createCategorizationRouter } from "./categorization/categorization.router";
import { createCircuitBreaker } from "./transcription/circuit-breaker";
import { createProfileRouter } from "./user/profile.router";
import { createSearchRouter } from "./thoughts/search.router";

const PORT = parseInt(process.env.PORT ?? "3000", 10);

async function main() {
  const db = getPool();
  const { app, logger, requireAuth } = createApp({ userStore: new PgUserStore(db) });

  const storage = createS3StorageClient();
  const claude = createClaudeClient(process.env.ANTHROPIC_API_KEY);
  const claudeBreaker = createCircuitBreaker({ failureThreshold: 5, recoveryTimeMs: 60_000 });
  const categorizationService = createCategorizationService(db, claude, claudeBreaker);

  // Capture router registers POST /capture internally — mount at /api/thoughts
  // so the full path resolves to POST /api/thoughts/capture.
  // Pass categorizationService so it auto-categorizes after every text capture.
  app.use("/api/thoughts", requireAuth, createCaptureRouter(db, storage, categorizationService));
  app.use("/api/thoughts", requireAuth, createThoughtsRouter(db));
  app.use("/api/categories", requireAuth, createCategoriesRouter(db));
  app.use("/api/action-items", requireAuth, createActionItemsRouter(db));
  app.use("/api/categorization", requireAuth, createCategorizationRouter(db, claude, claudeBreaker));
  app.use("/api/user", requireAuth, createProfileRouter(db));
  app.use("/api/thoughts", requireAuth, createSearchRouter(db));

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
