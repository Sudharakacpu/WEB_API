import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { prisma } from "../config/prisma.js";
import { AppError } from "../utils/errors.js";

export function issueToken(subject, kind) {
  return jwt.sign({ kind }, env.JWT_SECRET, { subject: String(subject), expiresIn: env.JWT_EXPIRES_IN, algorithm: "HS256" });
}

export function authenticate(kind) {
  return async (req, _res, next) => {
    try {
      const authorization = req.get("Authorization");
      if (!authorization?.startsWith("Bearer ")) {
        throw new AppError(401, "UNAUTHENTICATED", "A bearer access token is required");
      }

      let payload;
      try {
        payload = jwt.verify(authorization.slice(7), env.JWT_SECRET, { algorithms: ["HS256"] });
      } catch {
        throw new AppError(401, "INVALID_TOKEN", "The access token is invalid or expired");
      }
      if (payload.kind !== kind) throw new AppError(403, "WRONG_TOKEN_TYPE", "This token cannot access this resource");

      if (kind === "user") {
        const user = await prisma.user.findUnique({
          where: { id: Number(payload.sub) },
          select: {
            id: true,
            username: true,
            role: true,
            provinceId: true,
            districtId: true,
            active: true,
            district: { select: { provinceId: true } }
          }
        });
        if (!user?.active) throw new AppError(401, "ACCOUNT_INACTIVE", "The user account is unavailable");
        req.principal = { kind, ...user, provinceId: user.provinceId ?? user.district?.provinceId ?? null };
      } else {
        const installation = await prisma.solarInstallation.findUnique({
          where: { id: Number(payload.sub) },
          select: { id: true, active: true }
        });
        if (!installation?.active) throw new AppError(401, "DEVICE_INACTIVE", "The installation is unavailable");
        req.principal = { kind, installationId: installation.id };
      }
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function authorize(...roles) {
  return (req, _res, next) => {
    if (!req.principal || req.principal.kind !== "user" || !roles.includes(req.principal.role)) {
      return next(new AppError(403, "FORBIDDEN", "This role cannot perform the requested operation"));
    }
    next();
  };
}
