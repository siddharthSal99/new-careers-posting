// Stand-in for blake3-wasm, whose browser build doesn't bundle with Turbopack. The LaTeX engine
// (@siglum/engine) only uses BLAKE3 to speed up cache-key hashing and falls back to its built-in
// DJB2 hash when the import fails, which this module makes happen.
throw new Error("blake3-wasm is not bundled in this app");
