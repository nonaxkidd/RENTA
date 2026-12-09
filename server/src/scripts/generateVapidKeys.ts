// Prints a new VAPID key pair for Web Push (npm run vapid:generate). Paste the three lines into the
// server env (.env locally, project settings on Vercel). Keep VAPID_PRIVATE_KEY secret; changing the
// keys invalidates every existing browser subscription (users turn push on again).
import { generateKeyPairSync } from "crypto";

const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const jwk = privateKey.export({ format: "jwk" });

if (!jwk.d || !jwk.x || !jwk.y) {
  console.error("Could not export the generated key pair.");
  process.exit(1);
}

// The public key is the 65-byte uncompressed point 0x04 || x || y; the private key is the raw 32-byte d.
const publicKey = Buffer.concat([
  Buffer.from([0x04]),
  Buffer.from(jwk.x, "base64url"),
  Buffer.from(jwk.y, "base64url"),
]).toString("base64url");
const privateKeyRaw = Buffer.from(jwk.d, "base64url").toString("base64url");

console.log("# Web Push (VAPID) keys — add these to the server environment.");
console.log("# VAPID_SUBJECT must be a mailto: address or an https URL where push services can reach you.");
console.log(`VAPID_PUBLIC_KEY=${publicKey}`);
console.log(`VAPID_PRIVATE_KEY=${privateKeyRaw}`);
console.log("VAPID_SUBJECT=mailto:support@example.com");
