import type { FastifyInstance } from "fastify";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { loginSchema, registerSchema, type ApiUser, type Locale, type Role } from "@eui/shared";
import { users } from "../db/schema";

function toApiUser(user: typeof users.$inferSelect): ApiUser {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    role: user.role as Role,
    locale: user.locale as Locale,
  };
}

export function emailDomainAllowed(email: string, allowedDomain: string): boolean {
  const domain = email.split("@")[1];
  return domain !== undefined && domain.toLowerCase() === allowedDomain.toLowerCase();
}

export async function authRoutes(app: FastifyInstance) {
  app.post("/register", async (request, reply) => {
    const input = registerSchema.parse(request.body);

    if (!emailDomainAllowed(input.email, app.config.ALLOWED_EMAIL_DOMAIN)) {
      return reply.code(403).send({
        error: `Registration is limited to @${app.config.ALLOWED_EMAIL_DOMAIN} university emails`,
      });
    }

    const existing = await app.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, input.email))
      .limit(1);
    if (existing.length > 0) {
      return reply.code(409).send({ error: "An account with this email already exists" });
    }

    const passwordHash = await bcrypt.hash(input.password, 10);
    const inserted = await app.db
      .insert(users)
      .values({
        email: input.email,
        fullName: input.fullName,
        passwordHash,
        locale: input.locale,
      })
      .returning();
    const user = inserted[0]!;

    const token = app.jwt.sign({ sub: user.id, role: user.role as Role });
    return reply.code(201).send({ token, user: toApiUser(user) });
  });

  app.post("/login", async (request, reply) => {
    const input = loginSchema.parse(request.body);

    const rows = await app.db.select().from(users).where(eq(users.email, input.email)).limit(1);
    const user = rows[0];
    // Compare against a constant hash when the user is missing so response
    // timing does not reveal which emails have accounts.
    const hash = user?.passwordHash ?? "$2a$10$C6UzMDM.H6dfI/f/IKcEeO7ZBpom48TCbT2iyB6DdY8Vv3lLPKVUS";
    const valid = await bcrypt.compare(input.password, hash);
    if (!user || !valid) {
      return reply.code(401).send({ error: "Invalid email or password" });
    }

    const token = app.jwt.sign({ sub: user.id, role: user.role as Role });
    return reply.send({ token, user: toApiUser(user) });
  });

  app.get("/me", { onRequest: [app.authenticate] }, async (request, reply) => {
    const rows = await app.db
      .select()
      .from(users)
      .where(eq(users.id, request.user.sub))
      .limit(1);
    const user = rows[0];
    if (!user) return reply.code(401).send({ error: "Account no longer exists" });
    return reply.send({ user: toApiUser(user) });
  });
}
