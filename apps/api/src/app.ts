import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import cors from "@fastify/cors";
import jwt from "@fastify/jwt";
import multipart from "@fastify/multipart";
import { ZodError } from "zod";
import type { Role } from "@eui/shared";
import type { Config } from "./config";
import { createDb, type Db } from "./db/client";
import { LocalFileStorage, type FileStorage } from "./lib/storage";
import { createMailer, type Mailer } from "./lib/mailer";
import { authRoutes } from "./routes/auth";
import { courseRoutes } from "./routes/courses";
import { announcementRoutes } from "./routes/announcements";
import { materialRoutes } from "./routes/materials";
import { assignmentRoutes } from "./routes/assignments";
import { quizRoutes } from "./routes/quizzes";
import { gradebookRoutes } from "./routes/gradebook";
import { importCanvasRoutes } from "./routes/importCanvas";
import { notificationRoutes } from "./routes/notifications";
import { attendanceRoutes } from "./routes/attendance";
import { accreditationRoutes } from "./routes/accreditation";
import { airtrafficRoutes } from "./routes/airtraffic";
import { earlyWarningRoutes } from "./routes/earlywarning";
import { skillRoutes } from "./routes/skills";
import { calendarRoutes } from "./routes/calendar";

declare module "fastify" {
  interface FastifyInstance {
    db: Db;
    config: Config;
    storage: FileStorage;
    mailer: Mailer;
    authenticate: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
}

declare module "@fastify/jwt" {
  interface FastifyJWT {
    payload: { sub: string; role: Role };
    user: { sub: string; role: Role };
  }
}

export async function buildApp(config: Config) {
  const app = Fastify({
    logger: config.NODE_ENV === "test" ? false : { level: "info" },
  });

  const { db, sql } = createDb(config.DATABASE_URL);
  app.decorate("db", db);
  app.decorate("config", config);
  app.addHook("onClose", async () => {
    await sql.end();
  });

  app.decorate("storage", new LocalFileStorage(config.STORAGE_DIR));
  app.decorate("mailer", createMailer(config));

  await app.register(cors, { origin: true });
  await app.register(jwt, { secret: config.JWT_SECRET });
  await app.register(multipart, { limits: { fileSize: 50 * 1024 * 1024, files: 1 } });

  app.decorate("authenticate", async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      await request.jwtVerify();
    } catch {
      await reply.code(401).send({ error: "Authentication required" });
    }
  });

  app.setErrorHandler((error: unknown, _request, reply) => {
    if (error instanceof ZodError) {
      return reply.code(400).send({
        error: "Validation failed",
        issues: error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      });
    }
    const err = error as { statusCode?: number; message?: string };
    if (err.statusCode && err.statusCode < 500) {
      return reply.code(err.statusCode).send({ error: err.message ?? "Request failed" });
    }
    app.log.error(error);
    return reply.code(500).send({ error: "Internal server error" });
  });

  app.get("/health", async () => ({ status: "ok" }));

  await app.register(authRoutes, { prefix: "/api/auth" });
  await app.register(courseRoutes, { prefix: "/api" });
  await app.register(announcementRoutes, { prefix: "/api" });
  await app.register(materialRoutes, { prefix: "/api" });
  await app.register(assignmentRoutes, { prefix: "/api" });
  await app.register(quizRoutes, { prefix: "/api" });
  await app.register(gradebookRoutes, { prefix: "/api" });
  await app.register(importCanvasRoutes, { prefix: "/api" });
  await app.register(notificationRoutes, { prefix: "/api" });
  await app.register(attendanceRoutes, { prefix: "/api" });
  await app.register(accreditationRoutes, { prefix: "/api" });
  await app.register(airtrafficRoutes, { prefix: "/api" });
  await app.register(earlyWarningRoutes, { prefix: "/api" });
  await app.register(skillRoutes, { prefix: "/api" });
  await app.register(calendarRoutes, { prefix: "/api" });

  return app;
}
