import { X509Certificate } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer as createHttpsServer } from "node:https";
import os from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import selfsigned from "selfsigned";
import { createServer } from "vite";

// iPhone Safari reports "the network connection was lost" when Vite's HTTPS
// server negotiates HTTP/2. This serves a local certificate over HTTP/1.1.
const root = fileURLToPath(new URL(".", import.meta.url));
const certDir = join(root, "certs");
const keyPath = join(certDir, "dev-key.pem");
const certPath = join(certDir, "dev-cert.pem");

function lanAddresses() {
  const found = new Set();
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family !== "IPv4" || entry.internal) continue;
      if (entry.address.startsWith("169.254.")) continue;
      found.add(entry.address);
    }
  }
  return [...found].sort();
}

function certCovers(pem, addresses) {
  try {
    const san = new X509Certificate(pem).subjectAltName ?? "";
    return san.includes("DNS:localhost") && addresses.every((address) => san.includes(`IP Address:${address}`));
  } catch {
    return false;
  }
}

async function ensureCertificate(addresses) {
  try {
    const cert = await readFile(certPath);
    const key = await readFile(keyPath);
    if (certCovers(cert, ["127.0.0.1", ...addresses])) return { key, cert };
  } catch {
    // The certificate is created below.
  }

  const generated = await selfsigned.generate([{ name: "commonName", value: "RENTA local" }], {
    algorithm: "sha256",
    keySize: 2048,
    days: 365,
    extensions: [
      { name: "basicConstraints", cA: false },
      { name: "keyUsage", digitalSignature: true, keyEncipherment: true },
      { name: "extKeyUsage", serverAuth: true },
      {
        name: "subjectAltName",
        altNames: [
          { type: 2, value: "localhost" },
          { type: 7, ip: "127.0.0.1" },
          ...addresses.map((ip) => ({ type: 7, ip })),
        ],
      },
    ],
  });
  await mkdir(certDir, { recursive: true });
  await writeFile(keyPath, generated.private);
  await writeFile(certPath, generated.cert);
  return { key: generated.private, cert: generated.cert };
}

const addresses = lanAddresses();
const httpsOptions = await ensureCertificate(addresses);
const port = 5173;
const parent = createHttpsServer(httpsOptions);

const vite = await createServer({
  root,
  server: {
    middlewareMode: { server: parent },
    host: "0.0.0.0",
    port,
    strictPort: true,
    https: httpsOptions,
    allowedHosts: true,
    ws: { server: parent },
  },
});

parent.on("request", vite.middlewares);
await new Promise((resolve, reject) => {
  parent.once("error", reject);
  parent.listen(port, "0.0.0.0", resolve);
});

console.log(`Local:   https://localhost:${port}/`);
for (const address of addresses) console.log(`Network: https://${address}:${port}/`);
if (addresses.length === 0) {
  console.log("No network address found. Connect this computer before opening the site on a phone.");
}
