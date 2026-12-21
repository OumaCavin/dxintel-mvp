// Password hashing, sessions and role scope.
//
// Passwords are hashed with scrypt and compared with a timing-safe
// comparison. A dummy hash is verified against unknown identifiers so that a
// missing account and a wrong password take the same time.

import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";

const SCRYPT = { N: 16384, r: 8, p: 1, keyLength: 64 };

function scrypt(password, salt) {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, SCRYPT.keyLength, SCRYPT, (error, derived) => {
      if (error) reject(error);
      else resolve(derived);
    });
  });
}

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const derived = await scrypt(password, salt);
  return ["scrypt", SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString("hex"), derived.toString("hex")].join("$");
}

export async function verifyPassword(password, stored) {
  const parts = String(stored ?? "").split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, , , , saltHex, derivedHex] = parts;
  const expected = Buffer.from(derivedHex, "hex");
  let derived;
  try {
    derived = await scrypt(password, Buffer.from(saltHex, "hex"));
  } catch {
    return false;
  }
  if (expected.length !== derived.length) return false;
  return timingSafeEqual(expected, derived);
}

const DUMMY_HASH =
  "scrypt$16384$8$1$00000000000000000000000000000000$" +
  "0".repeat(128);

export async function verifyAgainstUnknown(password) {
  await verifyPassword(password, DUMMY_HASH);
  return false;
}

export function newSessionId() {
  return randomBytes(32).toString("hex");
}

// The scope a role may read. A focal point sees one facility, a county
// coordinator sees a county, a supervisor sees the whole dataset.
export function scopeFor(user) {
  if (!user) return null;
  if (user.role === "supervisor") return { facilityId: null, county: null };
  if (user.role === "county_coordinator") return { facilityId: null, county: user.county };
  return { facilityId: user.facility_id, county: user.county };
}

export function mayDecide(user) {
  return user?.role === "focal_point" || user?.role === "county_coordinator" || user?.role === "supervisor";
}

export function mayViewAudit(user) {
  return user?.role === "county_coordinator" || user?.role === "supervisor";
}
