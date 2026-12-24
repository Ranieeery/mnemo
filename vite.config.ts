/// <reference types="vitest/config" />
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
    plugins: [react(), tailwindcss()],

    resolve: {
        alias: {
            // Keeps a GPL dependency of JASSUB out of the app; the file says why.
            "rvfc-polyfill": fileURLToPath(new URL("./src/features/player/lib/noFramePolyfill.ts", import.meta.url)),
        },
    },
    // JASSUB draws styled subtitles in a worker that loads parts of itself on demand.
    worker: { format: "es" },
    // It finds its worker and WebAssembly next to its own files, which prebundling would move. Its dependencies in
    // CommonJS still need it.
    optimizeDeps: { exclude: ["jassub"], include: ["jassub > throughput", "jassub > lfa-ponyfill"] },

    // Keep Rust compiler errors visible in the terminal.
    clearScreen: false,
    build: {
        // The full icon set (~600 kB) is one lazy chunk, read from disk only when a picker or folder needs it.
        chunkSizeWarningLimit: 650,
        rolldownOptions: {
            output: {
                // Dependencies change less often than the app; keeping them apart keeps every chunk small.
                codeSplitting: {
                    groups: [
                        { name: "react", test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 2 },
                        // Icons stay out: the full lucide set loads on demand (FolderIcon's `loadAllIcons`), and the
                        // few icons used statically land next to the code that uses them.
                        {
                            name: "vendor",
                            // JASSUB stays out too: it loads with the first styled subtitle.
                            test: /node_modules[\\/](?!lucide-react[\\/]dist[\\/]esm[\\/]icons[\\/]|(jassub|abslink|lfa-ponyfill|throughput)[\\/])/,
                            priority: 1,
                        },
                    ],
                },
            },
        },
    },
    server: {
        // Tauri expects a fixed port and fails if it is taken.
        port: 1420,
        strictPort: true,
        host: host || false,
        hmr: host ? { protocol: "ws", host, port: 1421 } : undefined,
        watch: {
            ignored: ["**/src-tauri/**"],
        },
    },

    test: {
        include: ["src/**/*.test.{ts,tsx}", "scripts/**/*.test.ts"],
        environment: "jsdom",
        setupFiles: ["src/shared/test/setup.ts"],
        // Vitest skips CSS by default; the token file is read as text by a test that checks the build keeps them.
        css: { include: [/tokens\.css/] },
        // Prebundled, lucide loads as one module instead of ~1900, which keeps the tests that load every icon fast.
        deps: { optimizer: { client: { enabled: true, include: ["lucide-react"] } } },
    },
});
