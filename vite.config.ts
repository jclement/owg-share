import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { cloudflare } from "@cloudflare/vite-plugin";
import { TanStackRouterVite } from "@tanstack/router-plugin/vite";

export default defineConfig({
  plugins: [
    TanStackRouterVite({ routesDirectory: "src/routes", generatedRouteTree: "src/routeTree.gen.ts" }),
    react(),
    tailwindcss(),
    cloudflare(),
  ],
  // Same port as dev, so the RP_ORIGIN in .dev.vars (http://localhost:5173)
  // matches and passkeys work in preview too.
  preview: { port: 5173, strictPort: true },
});
