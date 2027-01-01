import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_LOCAL_AI,
  isLocalAddress,
  isLocalModel,
  needsChoicesFromModel,
  warmModel,
  type Poster,
} from "../src/localai";

// Answers the check that the model runs here as a local model, and every other
// request with `body`.
const answering = (body: unknown, ok = true) => {
  return vi.fn<Poster>(async (url) => ({
    ok,
    json: async () =>
      url.endsWith("/api/show") ? { details: { family: "qwen3" } } : body,
  }));
};

// The request that carries the question or the warm-up, as opposed to the
// check that the model runs on this computer.
const chatCall = (post: ReturnType<typeof answering>) =>
  post.mock.calls.find(([url]) => url.endsWith("/api/chat"));

const verdict = (needs: unknown) => ({
  message: { content: JSON.stringify({ needs_options: needs }) },
});

const on = { ...DEFAULT_LOCAL_AI, on: true };

describe("asking the local model", () => {
  // @spec QZ-070, QZ-072
  it("sends only the question to the model and unloads it afterwards", async () => {
    const post = answering(verdict(true));
    const result = await needsChoicesFromModel(
      "Which of these is a metal?",
      on,
      post,
    );
    expect(result).toBe(true);
    const [url, init] = chatCall(post)!;
    expect(url).toBe("http://127.0.0.1:11434/api/chat");
    const body = JSON.parse(init.body);
    expect(body).toMatchObject({
      model: on.model,
      stream: false,
      think: false,
      keep_alive: 0,
    });
    const prompt = JSON.stringify(body.messages);
    expect(prompt).toContain("Which of these is a metal?");
    expect(prompt).not.toContain("Options");
  });

  // @spec QZ-070
  it("says false when the model says the question stands alone", async () => {
    const post = answering(verdict(false));
    expect(await needsChoicesFromModel("Who wrote Hamlet?", on, post)).toBe(
      false,
    );
  });

  // @spec QZ-072
  it("uses the address it is given", async () => {
    const post = answering(verdict(false));
    await needsChoicesFromModel(
      "Q?",
      { ...on, address: "http://localhost:9999/" },
      post,
    );
    expect(chatCall(post)?.[0]).toBe("http://localhost:9999/api/chat");
  });

  // @spec QZ-071
  it.each([
    ["an error answer", answering({}, false)],
    ["a missing verdict", answering({ message: { content: "{}" } })],
    ["a verdict that is not a yes or no", answering(verdict("maybe"))],
    ["text that is not JSON", answering({ message: { content: "yes" } })],
    ["an empty answer", answering({})],
    [
      "a model that cannot be reached",
      vi.fn<Poster>(async () => {
        throw new Error("connection refused");
      }),
    ],
  ])("gives no verdict for %s", async (_name, post) => {
    expect(await needsChoicesFromModel("Q?", on, post)).toBeUndefined();
  });

  // @spec QZ-071
  it("gives up after 15 seconds", async () => {
    vi.useFakeTimers();
    try {
      const post = vi.fn<Poster>(
        (_url, init) =>
          new Promise((_resolve, reject) => {
            init.signal.addEventListener("abort", () =>
              reject(new Error("aborted")),
            );
          }),
      );
      const pending = needsChoicesFromModel("Q?", on, post);
      await vi.advanceTimersByTimeAsync(14_000);
      let settled = false;
      void pending.then(() => {
        settled = true;
      });
      await vi.advanceTimersByTimeAsync(0);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1_500);
      expect(await pending).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("which addresses count as the streaming machine", () => {
  // @spec QZ-072
  it.each([
    "http://127.0.0.1:11434",
    "http://localhost:11434",
    "http://localhost",
    "http://[::1]:11434/",
  ])("accepts %s", (address) => {
    expect(isLocalAddress(address)).toBe(true);
  });

  // @spec QZ-072
  it.each([
    "https://example.com",
    "http://192.168.1.20:11434",
    "http://localhost.example.com",
    "ftp://localhost",
    "localhost:11434",
    "",
  ])("rejects %s", (address) => {
    expect(isLocalAddress(address)).toBe(false);
  });

  // @spec QZ-073
  it("ships with the check off", () => {
    expect(DEFAULT_LOCAL_AI.on).toBe(false);
    expect(isLocalAddress(DEFAULT_LOCAL_AI.address)).toBe(true);
  });
});

describe("warming the model up", () => {
  // @spec QZ-074
  it("loads the model and keeps it for five minutes, without a question", async () => {
    const post = answering({ details: { family: "qwen3" } });
    await warmModel(on, post);
    const [url, init] = chatCall(post)!;
    expect(url).toBe("http://127.0.0.1:11434/api/chat");
    expect(JSON.parse(init.body)).toEqual({
      model: on.model,
      stream: false,
      keep_alive: "5m",
    });
  });

  // @spec QZ-074
  it("does not throw when the model cannot be reached", async () => {
    const post = vi.fn<Poster>(async () => {
      throw new Error("connection refused");
    });
    await expect(warmModel(on, post)).resolves.toBeUndefined();
  });
});

describe("which models stay on the streaming machine", () => {
  // @spec QZ-072
  it.each(["qwen3:1.7b", "qwen3:0.6b", "llama3.2"])("accepts %s", (name) => {
    expect(isLocalModel(name)).toBe(true);
  });

  // @spec QZ-072
  it.each([
    "gpt-oss:120b-cloud",
    "qwen3-coder:480b-cloud",
    "x:cloud",
    " Y-CLOUD ",
  ])("rejects the cloud model %s", (name) => {
    expect(isLocalModel(name)).toBe(false);
  });

  // @spec QZ-072
  it("sends nothing for a cloud model", async () => {
    const post = answering(verdict(true));
    const cloud = { ...on, model: "gpt-oss:120b-cloud" };
    expect(await needsChoicesFromModel("Q?", cloud, post)).toBeUndefined();
    await warmModel(cloud, post);
    expect(post).not.toHaveBeenCalled();
  });
});

describe("a model that Ollama runs on a remote host", () => {
  const routed = (show: unknown, showOk = true) =>
    vi.fn<Poster>(async (url) =>
      url.endsWith("/api/show")
        ? { ok: showOk, json: async () => show }
        : { ok: true, json: async () => verdict(true) },
    );

  // @spec QZ-072
  it.each([
    [
      "a remote host",
      { details: { family: "qwen3" }, remote_host: "https://ollama.com:443" },
    ],
    [
      "a remote model",
      { details: { family: "qwen3" }, remote_model: "gpt-oss:120b" },
    ],
  ])("is not sent a question when it reports %s", async (_name, info) => {
    const post = routed(info);
    expect(await needsChoicesFromModel("Q?", on, post)).toBeUndefined();
    await warmModel(on, post);
    expect(chatCall(post)).toBeUndefined();
  });

  // @spec QZ-072
  it("is not sent a question when Ollama will not describe the model", async () => {
    const post = routed({}, false);
    expect(await needsChoicesFromModel("Q?", on, post)).toBeUndefined();
    expect(chatCall(post)).toBeUndefined();
  });

  // @spec QZ-072
  it.each([
    ["nothing", null],
    ["an empty object", {}],
    ["a list", []],
    ["text", "ok"],
    ["an error body", { error: "unavailable" }],
    ["details that are not an object", { details: "none" }],
  ])(
    "is not sent a question when Ollama describes it as %s",
    async (_name, info) => {
      const post = routed(info);
      expect(await needsChoicesFromModel("Q?", on, post)).toBeUndefined();
      await warmModel(on, post);
      expect(chatCall(post)).toBeUndefined();
    },
  );

  // @spec QZ-072
  it("is sent the question when it reports no remote host", async () => {
    const post = routed({ details: { family: "qwen3" } });
    expect(await needsChoicesFromModel("Q?", on, post)).toBe(true);
  });
});
