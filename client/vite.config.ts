import { readFileSync } from "node:fs";
import { hostname } from "node:os";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

function loadLanTls() {
  try {
    return {
      key: readFileSync(fileURLToPath(new URL("../.cert/iart-lan.key", import.meta.url))),
      cert: readFileSync(fileURLToPath(new URL("../.cert/iart-lan.crt", import.meta.url)))
    };
  } catch {
    throw new Error(
      "LAN HTTPS certificate is missing. Run `pnpm lan:cert` (or scripts/setup-lan-https.ps1) first."
    );
  }
}

export default defineConfig(({ mode }) => {
  const lanHttps = mode === "lan-https";
  const machine = hostname();
  return {
    server: {
      port: 5173,
      ...(lanHttps ? { host: "0.0.0.0", strictPort: true, https: loadLanTls() } : {}),
      // Temporary remote entries (tunnels) and LAN names: only the dev server
      // checks Host headers, production files are static. IP addresses are
      // accepted by Vite directly; .local covers mDNS names on phones.
      allowedHosts: [
        ".loca.lt",
        ".trycloudflare.com",
        ".ngrok-free.app",
        ".ngrok.io",
        ".local",
        machine,
        `${machine}.local`
      ],
      proxy: {
        "/api/collab": {
          target: "http://127.0.0.1:8787",
          rewrite: (path) => path.replace(/^\/api\/collab/, "")
        },
        "/ws": { target: "http://127.0.0.1:8787", ws: true }
      }
    },
    build: {
      target: "es2022",
      rolldownOptions: {
        input: ["index.html", "daw.html", "audio-demo.html", "pianoroll.html", "drawboard.html", "drawboard-perf.html"]
      }
    }
  };
});
