import type { Role } from "@print-archive/shared";

declare global {
  namespace Express {
    interface Request {
      /** Set by the authenticate middleware when a valid session exists. */
      auth?: {
        userId: string;
        sessionId: string;
        username: string;
        role: Role;
      };
    }
  }
}

export {};
