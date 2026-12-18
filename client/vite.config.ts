import { defineConfig } from "vite";

export default defineConfig({
  server: {
    port: 5173,
    // Temporary remote entries (tunnels) and LAN access: only the dev server
    // checks Host headers, production files are static.
    allowedHosts: ['.loca.lt', '.trycloudflare.com', '.ngrok-free.app', '.ngrok.io'],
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
      input: ["index.html", "audio-demo.html", "pianoroll.html", "drawboard.html", "drawboard-perf.html", "performance.html"]
    }
  }
});
