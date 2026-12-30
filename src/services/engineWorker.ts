import workerUrl from "./aiEngine.worker?worker&url";

/**
 * Starts the AI engine worker, also when the widget's files are on another origin than the page.
 * Browsers refuse a worker file from another origin, so it is then imported by a same-origin blob.
 */
export const createEngineWorker = (): Worker => {
  // Absolute in a build, root-relative on the development server.
  const { href, origin } = new URL(workerUrl, self.location.href);

  // The origins are compared because browsers may report the refusal as an exception or as a later
  // event. In a sandboxed frame self.origin is the effective origin, while location.origin is not.
  // A same-origin page needs no blob, so it does not have to allow "blob:" in its policy.
  // A page script with a top-level `var origin` replaces self.origin, so location.origin is the
  // second check. It is skipped in a sandboxed frame ("null"), where it would give the wrong answer.
  if (origin === self.origin || (self.origin !== "null" && origin === self.location.origin)) {
    return new Worker(href, { type: "module" });
  }

  // Messages wait until a static import has run; with a dynamic import the first could be lost.
  const wrapper = new Blob([`import ${JSON.stringify(href)};`], { type: "text/javascript" });
  // Not revoked: it is about 100 bytes per start, and early revocation is a compatibility risk.
  return new Worker(URL.createObjectURL(wrapper), { type: "module" });
};
