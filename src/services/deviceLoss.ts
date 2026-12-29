/**
 * Reports the loss of every GPU device requested through the given adapter prototype.
 * WebLLM only logs a lost device inside the worker, so the page would never learn about it.
 */
export const reportDeviceLoss = (
  adapterPrototype: Pick<GPUAdapter, "requestDevice">,
  report: (error: Error) => void
): void => {
  const requestDevice = adapterPrototype.requestDevice;

  adapterPrototype.requestDevice = async function (this: GPUAdapter, descriptor) {
    const device = await requestDevice.call(this, descriptor);
    // Every reason counts: WebLLM itself destroys the device when memory runs out.
    void device.lost.then((info) =>
      report(new Error(`WebGPU device was lost: ${info.message || info.reason}`))
    );
    return device;
  };
};
