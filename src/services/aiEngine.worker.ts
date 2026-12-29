import { WebWorkerMLCEngineHandler } from "@mlc-ai/web-llm";
import { reportDeviceLoss } from "./deviceLoss";

// reportError raises the worker's "error" event on the page, which aiEngine.ts handles.
if (typeof GPUAdapter !== "undefined") {
  reportDeviceLoss(GPUAdapter.prototype, (error) => reportError(error));
}

const handler = new WebWorkerMLCEngineHandler();
self.onmessage = (msg: MessageEvent) => {
  handler.onmessage(msg);
};
