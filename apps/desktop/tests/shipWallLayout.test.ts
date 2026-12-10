import { describe, expect, it } from "vitest";
import { buildDemoDocument } from "../src/data/stylesCatalog";
import { computeActiveFrame } from "../src/utils/wordSync";
import {
  computeShipWallTransform,
  computeShipWindowLayout,
  isConnectorWord,
  isShipCutoutWord,
} from "../src/utils/shipWallLayout";

describe("shipWallLayout", () => {
  it("keeps paper cutout anchored cleanly to word index 4 across multi-word lines without flickering on connector words", () => {
    // "Every clock in the city slows down" -> index 4 ("city") is cutout; 0..3 & 5..6 stay clean
    expect(isShipCutoutWord(0, 7)).toBe(false);
    expect(isShipCutoutWord(3, 7)).toBe(false);
    expect(isShipCutoutWord(4, 7)).toBe(true);
    expect(isShipCutoutWord(5, 7)).toBe(false);
    expect(isShipCutoutWord(9, 10)).toBe(true);

    // Shorter 3-4 word lines accent the concluding anchor word
    expect(isShipCutoutWord(2, 3)).toBe(true);
    expect(isShipCutoutWord(0, 3)).toBe(false);
  });

  it("retains cutout badge on 'city' while sliding upward into 'slows' and keeps one exiting top word for smooth fade-out", () => {
    const doc = buildDemoDocument("ship");
    const earlyWords = computeActiveFrame(doc, 0).words;

    // Step 4: active = "city" (index 4). Expect winStart=1, renderStart=0 ("Every" exits smoothly upward)
    const atCity = computeShipWindowLayout(earlyWords, 4, 1, "hero");
    expect(atCity.winStart).toBe(1);
    expect(atCity.renderStart).toBe(0);
    expect(atCity.rows[0]?.text).toBe("Every");
    expect(atCity.rows[0]?.isExitingRow).toBe(true);
    expect(atCity.rows[0]?.opacity).toBe(0);

    const cityRow = atCity.rows.find((r) => r.text === "city");
    expect(cityRow?.isCutout).toBe(true);
    expect(cityRow?.isExitingRow).toBe(false);

    // Step 5: active = "slows" (index 5). "city" slides upward while retaining paper-cutout tape!
    const atSlows = computeShipWindowLayout(earlyWords, 5, 1, "hero");
    const cityStillBoxed = atSlows.rows.find((r) => r.text === "city");
    const slowsRow = atSlows.rows.find((r) => r.text === "slows");
    expect(cityStillBoxed?.isCutout).toBe(true);
    expect(cityStillBoxed?.opacity).toBe(1);
    expect(slowsRow?.isCutout).toBe(false);
    expect(atSlows.rows[0]?.text).toBe("clock");
    expect(atSlows.rows[0]?.isExitingRow).toBe(true);
  });

  it("differentiates connector words vs hero/accent words and produces deterministic reduced-motion wall transform", () => {
    expect(isConnectorWord("the")).toBe(true);
    expect(isConnectorWord("in")).toBe(true);
    expect(isConnectorWord("Streetlights")).toBe(false);

    const reduced = computeShipWallTransform(5000, 1.05, true, "hero");
    const reducedLater = computeShipWallTransform(12000, 1.05, true, "hero");
    expect(reduced).toBe(reducedLater);
    expect(reduced).toContain("perspective(920px)");

    const liveA = computeShipWallTransform(1000, 1, false, "hero");
    const liveB = computeShipWallTransform(2500, 1, false, "hero");
    expect(liveA).not.toBe(liveB);
  });
});
