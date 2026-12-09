import type { NextFunction, Request, Response } from "express";
import { verifyAccessToken } from "./jwt";
import { findUserById } from "./repository";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      userId?: string;
    }
  }
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Missing or invalid Authorization header" });
  }

  const token = header.slice("Bearer ".length);
  try {
    const payload = verifyAccessToken(token);
    req.userId = payload.sub;
    next();
  } catch {
    return res.status(401).json({ error: "Invalid or expired token" });
  }
}

// Guests browse; a valid token just personalises the response. A bad token is treated as a guest.
export function optionalAuth(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (header?.startsWith("Bearer ")) {
    try {
      req.userId = verifyAccessToken(header.slice("Bearer ".length)).sub;
    } catch {
      // expired or forged: carry on as a guest
    }
  }
  next();
}

export async function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (!req.userId) return res.status(401).json({ error: "Authentication required" });
  const user = await findUserById(req.userId);
  if (!user?.is_admin) return res.status(403).json({ error: "Admin access required" });
  next();
}
