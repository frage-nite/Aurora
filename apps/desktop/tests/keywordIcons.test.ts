import { describe, expect, it } from "vitest";
import { matchKeywordIcon } from "../src/utils/keywordIcons";

describe("matchKeywordIcon multilingual emoji pack", () => {
  it("matches English lyric keywords", () => {
    expect(matchKeywordIcon("moonlight")).not.toBeNull();
    expect(matchKeywordIcon("heart")).not.toBeNull();
    expect(matchKeywordIcon("rose")).not.toBeNull();
    expect(matchKeywordIcon("diamond")).not.toBeNull();
  });

  it("matches Hindi (Devanagari and Hinglish) lyric keywords", () => {
    expect(matchKeywordIcon("दिल")).not.toBeNull();
    expect(matchKeywordIcon("चाँद")).not.toBeNull();
    expect(matchKeywordIcon("बारिश")).not.toBeNull();
    expect(matchKeywordIcon("ishq")).not.toBeNull();
    expect(matchKeywordIcon("raat")).not.toBeNull();
  });

  it("matches Punjabi (Gurmukhi and Romanized) lyric keywords", () => {
    expect(matchKeywordIcon("ਦਿਲ")).not.toBeNull();
    expect(matchKeywordIcon("ਚੰਨ")).not.toBeNull();
    expect(matchKeywordIcon("ਫੁੱਲ")).not.toBeNull();
    expect(matchKeywordIcon("chann")).not.toBeNull();
    expect(matchKeywordIcon("bhangra")).not.toBeNull();
  });

  it("matches Japanese (Kanji/Kana and Romaji) lyric keywords", () => {
    expect(matchKeywordIcon("月")).not.toBeNull();
    expect(matchKeywordIcon("星")).not.toBeNull();
    expect(matchKeywordIcon("桜")).not.toBeNull();
    expect(matchKeywordIcon("愛")).not.toBeNull();
    expect(matchKeywordIcon("yoru")).not.toBeNull();
  });

  it("matches Korean (Hangul and Romanized) lyric keywords", () => {
    expect(matchKeywordIcon("사랑")).not.toBeNull();
    expect(matchKeywordIcon("달")).not.toBeNull();
    expect(matchKeywordIcon("별빛")).not.toBeNull();
    expect(matchKeywordIcon("눈물")).not.toBeNull();
    expect(matchKeywordIcon("sarang")).not.toBeNull();
  });

  it("returns null for non-matching filler words", () => {
    expect(matchKeywordIcon("the")).toBeNull();
    expect(matchKeywordIcon("and")).toBeNull();
  });
});
