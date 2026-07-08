import { describe, expect, it } from "vitest";
import { createCourseSchema, registerSchema } from "@eui/shared";
import { emailDomainAllowed } from "../src/routes/auth";
import { loadConfig } from "../src/config";

describe("emailDomainAllowed", () => {
  it("accepts the university domain, case-insensitively", () => {
    expect(emailDomainAllowed("seif@eui.edu.eg", "eui.edu.eg")).toBe(true);
    expect(emailDomainAllowed("seif@EUI.EDU.EG", "eui.edu.eg")).toBe(true);
  });

  it("rejects other domains and malformed emails", () => {
    expect(emailDomainAllowed("seif@gmail.com", "eui.edu.eg")).toBe(false);
    expect(emailDomainAllowed("seif@sub.eui.edu.eg", "eui.edu.eg")).toBe(false);
    expect(emailDomainAllowed("not-an-email", "eui.edu.eg")).toBe(false);
  });
});

describe("registerSchema", () => {
  it("normalizes email and requires a 10+ character password", () => {
    const parsed = registerSchema.parse({
      email: "  Seif@EUI.edu.eg ",
      fullName: "Seif El Zeiny",
      password: "longenough123",
    });
    expect(parsed.email).toBe("seif@eui.edu.eg");
    expect(parsed.locale).toBe("en");
    expect(() =>
      registerSchema.parse({ email: "a@eui.edu.eg", fullName: "A B", password: "short" }),
    ).toThrow();
  });
});

describe("createCourseSchema", () => {
  it("accepts codes like CSE 241 and uppercases them", () => {
    const parsed = createCourseSchema.parse({
      code: "cse 241",
      titleEn: "Database Systems",
      titleAr: "نظم قواعد البيانات",
      term: "Fall 2026",
    });
    expect(parsed.code).toBe("CSE 241");
  });

  it("rejects malformed codes", () => {
    expect(() =>
      createCourseSchema.parse({
        code: "241CSE",
        titleEn: "X Y",
        titleAr: "س ص",
        term: "Fall 2026",
      }),
    ).toThrow();
  });
});

describe("loadConfig", () => {
  it("applies defaults", () => {
    const config = loadConfig({} as NodeJS.ProcessEnv);
    expect(config.ALLOWED_EMAIL_DOMAIN).toBe("eui.edu.eg");
    expect(config.API_PORT).toBe(3001);
  });

  it("refuses the default JWT secret in production", () => {
    expect(() => loadConfig({ NODE_ENV: "production" } as NodeJS.ProcessEnv)).toThrow();
  });
});
