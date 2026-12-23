import nodemailer from "nodemailer";
import { config } from "../config.ts";
import { now, run } from "../db.ts";
import { plain } from "./text.ts";

const transport = config.smtpUrl ? nodemailer.createTransport(config.smtpUrl) : null;
export const emailReady = () => !!transport && !!config.mailFrom;

/** Sends a message, or records it in the email log when no mail server is set. */
export async function sendMail(to: string, subject: string, html: string, opts: { headers?: Record<string, string>; secret?: string } = {}): Promise<boolean> {
  let status = "not_sent", error = "";
  if (emailReady()) {
    try {
      await transport!.sendMail({ from: config.mailFrom, to, subject, html, text: plain(html), headers: opts.headers });
      status = "sent";
    } catch (e) {
      status = "failed"; error = String((e as Error).message).slice(0, 300);
    }
  } else if (opts.secret) {
    // Development only: codes and links go to the server log, never to the database.
    console.log(`[email not configured] ${to}: ${opts.secret}`);
  }
  const body = opts.secret ? "(contains a sign-in code or private link, not stored)" : plain(html).slice(0, 2000);
  await run("insert into outbox(to_email,subject,body,status,error,created_at) values(?,?,?,?,?,?)", to, subject, body, status, error, now());
  return status === "sent";
}

export function mailLayout(site: string, inner: string): string {
  return `<div style="font-family:'Noto Sans Devanagari',Arial,sans-serif;max-width:560px;margin:0 auto;color:#22142a;line-height:1.7">
<p style="border-top:6px solid #5b2160;padding-top:10px;font-weight:700;font-size:20px;margin:0 0 20px">${site}</p>${inner}</div>`;
}
