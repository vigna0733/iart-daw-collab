import { defineConfig } from "vite";

export default defineConfig({
  server: {
    port: 5173
  },
  build: {
    target: "es2022",
    rolldownOptions: {
      input: ["index.html", "audio-demo.html", "pianoroll.html"]
    }
  }
});
