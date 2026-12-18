import { createCollaborationServer } from "./server.js";

const { http, close } = createCollaborationServer();
// `--lan` is the temporary entry for colleagues on the same network: listen on
// every interface instead of loopback only.
const lan = process.argv.includes("--lan");
const host = process.env.IART_SERVER_HOST ?? (lan ? "0.0.0.0" : "127.0.0.1");
const port = Number(process.env.IART_SERVER_PORT ?? 8787);
http.listen(port, host, () => {
  const address = http.address();
  const actualPort = typeof address === "object" && address ? address.port : port;
  console.log(`iart collaboration server at http://${host}:${actualPort}`);
});
process.once("SIGINT", () => { void close(); });
process.once("SIGTERM", () => { void close(); });
