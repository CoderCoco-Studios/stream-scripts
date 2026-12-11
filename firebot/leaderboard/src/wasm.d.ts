// esbuild's binary loader, and its stand-in in vitest.config.mjs, import a .wasm file as bytes.
declare module "*.wasm" {
  const bytes: Uint8Array;
  export default bytes;
}
