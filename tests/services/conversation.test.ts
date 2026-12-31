import { beforeEach, describe, expect, it, jest } from "@jest/globals";

type SendMessage = (typeof import("../../src/services/aiEngine"))["sendMessage"];
type Result = Awaited<ReturnType<SendMessage>>;
type Conversation = typeof import("../../src/services/conversation");
interface Entry {
  role: string;
  text: string;
  notice?: string;
}

const sendMessage = jest.fn<SendMessage>();
const abort = jest.fn();
const startNewChat = jest.fn<() => Promise<void>>();
const destroyEngine = jest.fn<() => Promise<void>>();

jest.mock("../../src/services/aiEngine", () => ({
  sendMessage: (...args: Parameters<SendMessage>) => sendMessage(...args),
  abort: () => abort(),
  startNewChat: () => startNewChat(),
  destroyEngine: () => destroyEngine(),
}));

const completed = (text: string): Result => ({ text, truncated: false });

/** The next reply of the engine, streamed and settled by hand. */
const nextReply = () => {
  let onToken!: (token: string) => void;
  let resolve!: (result: Result) => void;
  let reject!: (error: unknown) => void;
  sendMessage.mockImplementationOnce((_text, listener) => {
    onToken = listener;
    return new Promise<Result>((res, rej) => {
      resolve = res;
      reject = rej;
    });
  });
  return {
    emit: (token: string) => onToken(token),
    finish: (result: Result) => resolve(result),
    fail: (error: unknown) => reject(error),
  };
};

const pendingVoid = (mock: jest.Mock<() => Promise<void>>) => {
  let resolve!: () => void;
  mock.mockImplementationOnce(() => new Promise<void>((res) => (resolve = res)));
  return () => resolve();
};

const named = (name: string): Error => Object.assign(new Error("internal details"), { name });

describe("conversation service", () => {
  let conversation: Conversation;
  const entries = (): Entry[] => conversation.messages.value.map((message: Entry) => ({ ...message }));

  beforeEach(async () => {
    jest.resetModules();
    sendMessage.mockReset();
    abort.mockReset();
    startNewChat.mockReset().mockResolvedValue(undefined);
    destroyEngine.mockReset().mockResolvedValue(undefined);
    conversation = await import("../../src/services/conversation");
  });

  it("A1 adds the message and an empty reply at once, streams in order and returns the reply", async () => {
    const reply = nextReply();
    const outcome = conversation.send("Question");

    expect(sendMessage).toHaveBeenCalledWith("Question", expect.any(Function));
    expect(entries()).toEqual([
      { role: "user", text: "Question" },
      { role: "assistant", text: "" },
    ]);

    reply.emit("Hel");
    expect(entries()[1]?.text).toBe("Hel");
    reply.emit("lo");
    expect(entries()[1]?.text).toBe("Hello");

    reply.finish(completed("Hello"));
    await expect(outcome).resolves.toEqual({ role: "assistant", text: "Hello" });
    expect(entries()).toEqual([
      { role: "user", text: "Question" },
      { role: "assistant", text: "Hello" },
    ]);
  });

  it.each([
    ["ContentUnavailableError", named("ContentUnavailableError"), "contentUnavailable"],
    ["InputTooLongError", named("InputTooLongError"), "errorMessageTooLong"],
    ["ContextOverflowError", named("ContextOverflowError"), "errorConversationTooLong"],
    ["any other Error", named("Error"), "errorGeneric"],
    ["a thrown non-Error", "boom", "errorGeneric"],
  ])("A2 gives %s its message key as the notice", async (_name, error, notice) => {
    sendMessage.mockRejectedValue(error);

    const expected = { role: "assistant", text: "", notice };
    await expect(conversation.send("Question")).resolves.toEqual(expected);
    expect(entries()).toEqual([{ role: "user", text: "Question" }, expected]);
  });

  it.each([false, true])(
    "A2 marks a reply without text as an empty response (truncated: %s)",
    async (truncated) => {
      sendMessage.mockResolvedValue({ text: "", truncated });

      await expect(conversation.send("Question")).resolves.toEqual({
        role: "assistant",
        text: "",
        notice: "errorEmptyResponse",
      });
    }
  );

  it("A2 ends a truncated reply with an ellipsis and no notice", async () => {
    const reply = nextReply();
    const outcome = conversation.send("Question");
    reply.emit("Hello");
    reply.finish({ text: "Hello", truncated: true });

    await expect(outcome).resolves.toEqual({ role: "assistant", text: "Hello …" });
    expect(entries()[1]).toEqual({ role: "assistant", text: "Hello …" });
  });

  it.each([
    ["any Error", named("Error")],
    ["ContextOverflowError", named("ContextOverflowError")],
    ["a thrown non-Error", "boom"],
  ])(
    "A1 keeps the text of a reply that fails after some text with %s, marks it incomplete and returns it",
    async (_name, error) => {
      const reply = nextReply();
      const outcome = conversation.send("Question");
      reply.emit("Hel");
      reply.fail(error);

      const expected = { role: "assistant", text: "Hel", notice: "replyIncomplete" };
      await expect(outcome).resolves.toEqual(expected);
      expect(entries()).toEqual([{ role: "user", text: "Question" }, expected]);
    }
  );

  it("A3 removes a stopped reply without text and returns null", async () => {
    sendMessage.mockResolvedValue({ text: "", truncated: false, aborted: true });

    await expect(conversation.send("Question")).resolves.toBeNull();
    expect(entries()).toEqual([{ role: "user", text: "Question" }]);
  });

  it("A3 keeps a stopped reply with text, without a notice, and returns null", async () => {
    const reply = nextReply();
    const outcome = conversation.send("Question");
    reply.emit("Hel");
    reply.finish({ text: "Hel", truncated: false, aborted: true });

    await expect(outcome).resolves.toBeNull();
    expect(entries()).toEqual([
      { role: "user", text: "Question" },
      { role: "assistant", text: "Hel" },
    ]);
  });

  it.each([
    ["newChat", "result"],
    ["newChat", "error"],
    ["destroyChat", "result"],
    ["destroyChat", "error"],
  ] as const)(
    "A4 %s() clears at once and ignores late text and a late %s of the old reply",
    async (clear, ending) => {
      const old = nextReply();
      const oldOutcome = conversation.send("Old question");
      old.emit("Old");
      const engineCall = clear === "newChat" ? startNewChat : destroyEngine;
      const finishClearing = pendingVoid(engineCall);

      const cleared = conversation[clear]();
      expect(entries()).toEqual([]);
      finishClearing();
      await cleared;
      expect(engineCall).toHaveBeenCalledTimes(1);

      const fresh = nextReply();
      const freshOutcome = conversation.send("New question");
      fresh.emit("New");
      old.emit(" late");
      if (ending === "result") old.finish(completed("Old late"));
      else old.fail(named("Error"));

      await expect(oldOutcome).resolves.toBeNull();
      expect(entries()).toEqual([
        { role: "user", text: "New question" },
        { role: "assistant", text: "New" },
      ]);
      fresh.finish(completed("New"));
      await freshOutcome;
    }
  );

  it("A4 destroyChat() resolves only after the engine has been destroyed", async () => {
    const finishDestroy = pendingVoid(destroyEngine);
    let resolved = false;
    const destroyed = conversation.destroyChat().then(() => (resolved = true));
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(resolved).toBe(false);

    finishDestroy();
    await destroyed;
    expect(resolved).toBe(true);
  });

  it("A5 reports a running reset and does not start a second one", async () => {
    const finishReset = pendingVoid(startNewChat);
    expect(conversation.isResetting.value).toBe(false);

    const first = conversation.newChat();
    expect(conversation.isResetting.value).toBe(true);
    const second = conversation.newChat();
    expect(startNewChat).toHaveBeenCalledTimes(1);

    finishReset();
    await Promise.all([first, second]);
    expect(conversation.isResetting.value).toBe(false);
  });

  it("A5 still clears the list and ends the reset when startNewChat rejects", async () => {
    sendMessage.mockResolvedValue(completed(""));
    await conversation.send("Question");
    startNewChat.mockRejectedValue(new Error("reset failed"));

    await expect(conversation.newChat()).resolves.toBeUndefined();

    expect(entries()).toEqual([]);
    expect(conversation.isResetting.value).toBe(false);
  });

  it("A6 stops the reply only when the last widget is released", () => {
    const releaseFirst = conversation.attachWidget();
    const releaseSecond = conversation.attachWidget();

    releaseFirst();
    expect(abort).not.toHaveBeenCalled();
    releaseSecond();
    expect(abort).toHaveBeenCalledTimes(1);
  });
});
