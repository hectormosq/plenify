import crypto from "node:crypto";
import { Request, RequestHandler } from "express";

export const BANK_API_KEY_HEADER = "x-plenify-bank-key";

/**
 * Only the Next.js proxy (/api/bank/*), which has already checked the Google
 * session, knows this shared secret. Without a configured key every request
 * is refused, so the bank routes are never open by accident.
 */
export function requireBankApiKey(apiKey?: string): RequestHandler {
  return (req, res, next) => {
    const sent = req.header(BANK_API_KEY_HEADER) ?? "";
    if (
      !apiKey ||
      sent.length !== apiKey.length ||
      !crypto.timingSafeEqual(Buffer.from(sent), Buffer.from(apiKey))
    ) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    next();
  };
}

export const OWNER_HEADER = "x-plenify-owner";

/**
 * The owner (Google `sub`, or `guest:<uuid>`) is set by the Next.js proxy only,
 * and trusted only because the request also carries the shared key.
 */
export const requireOwner: RequestHandler = (req, res, next) => {
  if (!req.header(OWNER_HEADER)) {
    res.status(401).json({ error: "Unknown user" });
    return;
  }
  next();
};

export const ownerOf = (req: Request) => req.header(OWNER_HEADER) as string;
