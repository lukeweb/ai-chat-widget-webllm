/**
 * @jest-environment jsdom
 */
import { beforeEach, describe, expect, it } from "@jest/globals";
import { readEmbedAttributes } from "../../src/widget/embedAttributes";

describe("readEmbedAttributes", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("returns an empty object when the host script tag is absent", () => {
    document.body.innerHTML = '<script src="other.js"></script>';

    expect(readEmbedAttributes(document)).toEqual({});
  });

  it("reads content-src and lang from the marked script tag", () => {
    document.body.innerHTML =
      '<script data-ai-chat-widget data-content-src=" /kb.json " data-lang="pl"></script>';

    expect(readEmbedAttributes(document)).toEqual({ contentSrc: "/kb.json", lang: "pl" });
  });

  it("omits blank values", () => {
    document.body.innerHTML = '<script data-ai-chat-widget data-content-src=" " data-lang=""></script>';

    expect(readEmbedAttributes(document)).toEqual({});
  });

  it("ignores data attributes on unmarked scripts", () => {
    document.body.innerHTML = '<script data-content-src="/nope.json"></script>';

    expect(readEmbedAttributes(document)).toEqual({});
  });

  it("returns the nonce property of the marked script when present", () => {
    document.body.innerHTML = '<script data-ai-chat-widget nonce="host-nonce"></script>';

    expect(readEmbedAttributes(document)).toEqual({ nonce: "host-nonce" });
  });

  it("omits nonce when the marked script has none", () => {
    document.body.innerHTML = '<script data-ai-chat-widget></script>';

    expect(readEmbedAttributes(document)).toEqual({});
  });
});
