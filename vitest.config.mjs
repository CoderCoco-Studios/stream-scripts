import { readFileSync } from "node:fs";
import { defineConfig } from "vitest/config";

// Imports a .wasm file as its bytes, as `esbuild --loader:.wasm=binary` does in the build.
const wasmAsBytes = {
  name: "wasm-as-bytes",
  enforce: "pre",
  load(id) {
    if (!id.endsWith(".wasm")) {
      return;
    }
    const base64 = readFileSync(id).toString("base64");
    return `export default new Uint8Array(Buffer.from("${base64}", "base64"));`;
  },
};

export default defineConfig({
  plugins: [wasmAsBytes],
  test: {
    // Without this Node loads a .wasm file under node_modules itself, bypassing the plugin.
    server: { deps: { inline: [/\.wasm$/] } },
  },
});
