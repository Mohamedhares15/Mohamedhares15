import nodemailer from "nodemailer";
import type { Config } from "../config";

/**
 * Email delivery behind an interface. With SMTP_URL configured (the
 * university's mail relay, decided with IT in Phase 0) real mail goes out;
 * without it, sends are silent no-ops so every environment works unchanged.
 * Notification rows in the database are the source of truth either way —
 * email is a best-effort mirror, never awaited on the request path.
 */
export interface Mailer {
  send(to: string, subject: string, text: string): Promise<void>;
}

export class NullMailer implements Mailer {
  async send(): Promise<void> {
    // Intentionally nothing: no SMTP configured.
  }
}

export class SmtpMailer implements Mailer {
  private transport: nodemailer.Transporter;

  constructor(
    smtpUrl: string,
    private readonly from: string,
  ) {
    this.transport = nodemailer.createTransport(smtpUrl);
  }

  async send(to: string, subject: string, text: string): Promise<void> {
    await this.transport.sendMail({ from: this.from, to, subject, text });
  }
}

export function createMailer(config: Pick<Config, "SMTP_URL" | "EMAIL_FROM">): Mailer {
  return config.SMTP_URL ? new SmtpMailer(config.SMTP_URL, config.EMAIL_FROM) : new NullMailer();
}
