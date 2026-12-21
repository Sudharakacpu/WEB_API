import bcrypt from "bcryptjs";

export function hashSecret(secret) {
  return bcrypt.hash(secret, 12);
}

export function verifySecret(secret, hash) {
  return bcrypt.compare(secret, hash);
}
