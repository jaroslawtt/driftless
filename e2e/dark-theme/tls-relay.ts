import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:tls";

// A wss: front for the backend's websocket, for `pnpm e2e:dark-theme` only.
// The frontend runs as a production build there, and a production build
// accepts only a wss: COLLABORATION_URL. A certificate made for this run
// (the browser contexts ignore certificate errors) and bytes copied both
// ways to the plain backend port; nothing is read or changed on the way.
const [listenPort, backendPort] = process.argv.slice(2).map(Number);

if (listenPort === undefined || backendPort === undefined) {
  throw new Error("Usage: tls-relay.ts <listen port> <backend port>");
}

const directory = mkdtempSync(join(tmpdir(), "e2e-dark-theme-tls-"));
const key = join(directory, "key.pem");
const cert = join(directory, "cert.pem");

execFileSync(
  "openssl",
  [
    "req",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-keyout",
    key,
    "-out",
    cert,
    "-days",
    "1",
    "-subj",
    "/CN=127.0.0.1",
  ],
  { stdio: "ignore" },
);

createServer(
  { key: readFileSync(key), cert: readFileSync(cert) },
  (socket) => {
    const upstream = connect(backendPort, "127.0.0.1");

    socket.pipe(upstream).pipe(socket);
    socket.on("error", () => upstream.destroy());
    upstream.on("error", () => socket.destroy());
  },
).listen(listenPort, "127.0.0.1");
