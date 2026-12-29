import { describe, expect, it, jest } from "@jest/globals";
import { reportDeviceLoss } from "../../src/services/deviceLoss";

const flushAsync = () => new Promise<void>((resolve) => setImmediate(resolve));

const setup = (requestDevice: GPUAdapter["requestDevice"]) => {
  const prototype = { requestDevice };
  const report = jest.fn<(error: Error) => void>();
  reportDeviceLoss(prototype, report);
  return { adapter: Object.create(prototype) as GPUAdapter, report };
};

const makeDevice = () => {
  let lose!: (info: GPUDeviceLostInfo) => void;
  const lost = new Promise<GPUDeviceLostInfo>((resolve) => {
    lose = resolve;
  });
  return { device: { lost } as GPUDevice, lose };
};

describe("reportDeviceLoss", () => {
  it("passes the adapter, the descriptor and the device through without a report", async () => {
    const { device } = makeDevice();
    const calls: Array<{ self: unknown; descriptor: unknown }> = [];
    const { adapter, report } = setup(function (this: unknown, descriptor) {
      calls.push({ self: this, descriptor });
      return Promise.resolve(device);
    });
    const descriptor: GPUDeviceDescriptor = { requiredFeatures: ["shader-f16"] };

    const received = await adapter.requestDevice(descriptor);
    await flushAsync();

    expect(received).toBe(device);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.self).toBe(adapter);
    expect(calls[0]!.descriptor).toBe(descriptor);
    expect(report).not.toHaveBeenCalled();
  });

  it.each([
    ["destroyed", "Device was destroyed.", "WebGPU device was lost: Device was destroyed."],
    ["unknown", "GPU process crashed", "WebGPU device was lost: GPU process crashed"],
    ["destroyed", "", "WebGPU device was lost: destroyed"],
  ] as const)("reports a loss once for the reason %s and message %j", async (reason, message, text) => {
    const { device, lose } = makeDevice();
    const { adapter, report } = setup(() => Promise.resolve(device));
    await adapter.requestDevice();

    lose({ reason, message } as GPUDeviceLostInfo);
    await flushAsync();

    expect(report).toHaveBeenCalledTimes(1);
    expect(report.mock.calls[0]![0]).toBeInstanceOf(Error);
    expect(report.mock.calls[0]![0].message).toBe(text);
  });

  it("leaves a rejected device request unchanged", async () => {
    const failure = new TypeError("unsupported feature");
    const { adapter, report } = setup(() => Promise.reject(failure));

    await expect(adapter.requestDevice()).rejects.toBe(failure);
    expect(report).not.toHaveBeenCalled();
  });
});
