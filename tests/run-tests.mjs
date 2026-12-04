import { JSDOM } from "jsdom";
import { build, createServer } from "vite";

const dom = new JSDOM("", { url: "https://localhost:3000/" });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
// jsdom has no layout engine; real sizing is verified in a browser.
globalThis.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

// Each fixture evaluates its own module graph so its app binding stays isolated.
const [taskpaneBundle] = await build({
  configFile: false,
  logLevel: "error",
  build: {
    write: false,
    minify: false,
    target: "esnext",
    lib: {
      entry: "tests/taskpane-module.ts",
      name: "TaskpaneTestModule",
      formats: ["iife"],
    },
  },
});
globalThis.loadTaskpaneModuleForTest = new Function(
  taskpaneBundle.output.find((entry) => entry.type === "chunk").code +
    "\nreturn TaskpaneTestModule;"
);

const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
  appType: "custom",
});

try {
  await server.ssrLoadModule(`/tests/${process.argv[2]}.test.ts`);
} finally {
  await server.close();
}
