// Compiles LaTeX to PDF in the browser with the Siglum engine (TeX Live compiled to WebAssembly).
// The .tex never leaves the browser; only the compiler and TeX packages are downloaded, from
// packages.siglum.org, and cached by the browser after the first build.
// Browser-only: import it dynamically from a client component.

type Compiler = {
  init(): Promise<void>;
  compile(source: string, options?: { engine?: string }): Promise<{ success: true; pdf: Uint8Array } | { success: false; error: string }>;
};

let compilerPromise: Promise<Compiler> | null = null;

async function getCompiler(onProgress?: (stage: string, detail: string) => void): Promise<Compiler> {
  compilerPromise ??= (async () => {
    const { SiglumCompiler, resolveRuntime } = await import("@siglum/engine");
    const runtime = await resolveRuntime();
    const compiler = new SiglumCompiler({
      wasmUrl: runtime.wasmUrl,
      jsUrl: runtime.jsUrl,
      bundlesUrl: runtime.bundlesUrl,
      ctanProxyUrl: runtime.ctanProxyUrl,
      xzwasmUrl: runtime.xzwasmUrl,
      // Served from this app (copied in by scripts/copy-latex-worker.mjs) rather than resolved by the bundler.
      workerUrl: "/latex/worker.js",
      // cm-super provides the Type 1 versions of the text-companion fonts (e.g. tcrm1000, used by \textbullet).
      // The engine defers that bundle and can't recover a missing tcrm* font on its own, because cm-super
      // ships them under other file names (sfrm*) via a font map. Loading it up front makes the map
      // available; files are still fetched lazily, so only fonts the resume uses are downloaded.
      eagerBundles: { pdflatex: ["cm-super"] },
      onProgress,
    }) as unknown as Compiler;
    await compiler.init();
    return compiler;
  })().catch((e) => {
    compilerPromise = null;
    throw e;
  });
  return compilerPromise;
}

/** Compiles a single-file pdfLaTeX document. Throws with the LaTeX error if it doesn't compile. */
export async function compileLatex(tex: string, onProgress?: (stage: string, detail: string) => void): Promise<Uint8Array> {
  const compiler = await getCompiler(onProgress);
  const result = await compiler.compile(tex, { engine: "pdflatex" });
  if (!result.success) throw new Error(result.error);
  return result.pdf;
}
