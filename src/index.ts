import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import Fastify from "fastify";
import { Redis } from "ioredis";
import { Server } from "socket.io";
import { createAdapter } from "@socket.io/redis-adapter";
import { BitmapStore } from "./bitmapStore.js";
import { CHECKBOX_COUNT, config } from "./config.js";
import { UpdateBatcher } from "./updateBatcher.js";

const app = Fastify({ logger: true });
await app.register(cors, {
  origin: true,
  credentials: true
});
await app.register(helmet);

const redis = new Redis(config.REDIS_URL);
const redisPub = new Redis(config.REDIS_URL);
const redisSub = redisPub.duplicate();
const store = new BitmapStore(redis);

app.get("/health", async () => ({
  ok: true,
  checkedCount: await store.countChecked()
}));

app.get("/api/config", async () => ({
  checkboxCount: CHECKBOX_COUNT
}));

app.get("/api/count", async () => ({
  checkedCount: await store.countChecked()
}));

app.get<{ Querystring: { limit?: string } }>("/api/updates", async (request, reply) => {
  const limit = Number(request.query.limit ?? 100);

  try {
    return { updates: await store.getRecentUpdates(limit) };
  } catch (error) {
    request.log.warn({ error }, "Invalid updates request");
    return reply.code(400).send({ error: "Invalid update limit" });
  }
});

app.get<{ Querystring: { start?: string; length?: string } }>(
  "/api/range",
  async (request, reply) => {
    const start = Number(request.query.start ?? 0);
    const length = Number(request.query.length ?? 1000);

    try {
      const bits = await store.getRange(start, length);
      return { start, bits: [...bits] };
    } catch (error) {
      request.log.warn({ error }, "Invalid range request");
      return reply.code(400).send({ error: "Invalid range" });
    }
  }
);

const io = new Server(app.server, {
  cors: {
    origin: true,
    credentials: true
  }
});

io.adapter(createAdapter(redisPub, redisSub));
const batcher = new UpdateBatcher(io, store);

io.on("connection", (socket) => {
  socket.emit("server:hello", {
    checkboxCount: CHECKBOX_COUNT
  });

  socket.on("checkbox:set", async (message: unknown, ack?: (response: unknown) => void) => {
    const index = typeof message === "object" && message !== null ? Number((message as { index?: unknown }).index) : NaN;
    const value = typeof message === "object" && message !== null ? Number((message as { value?: unknown }).value) : NaN;

    if (!Number.isInteger(index) || (value !== 0 && value !== 1)) {
      ack?.({ ok: false, error: "Invalid payload" });
      return;
    }

    try {
      const update = await store.setBit(index, value);
      if (update.previous !== update.value) {
        batcher.queue({ index, value, userId: socket.id });
      }
      ack?.({ ok: true });
    } catch (error) {
      socket.emit("server:error", { error: "Toggle failed" });
      ack?.({ ok: false, error: "Toggle failed" });
    }
  });
});

batcher.start();

const close = async () => {
  batcher.stop();
  io.close();
  await app.close();
  redis.disconnect();
  redisPub.disconnect();
  redisSub.disconnect();
};

process.on("SIGTERM", () => void close());
process.on("SIGINT", () => void close());

await app.ready();
await app.listen({ port: config.PORT, host: "0.0.0.0" });
