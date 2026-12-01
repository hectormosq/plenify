import crypto from "node:crypto";
import { RequestHandler } from "express";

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
