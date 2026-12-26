import { describe, expect, it } from "vitest";

import { watchContextParts } from "../../lib/media/watch-context";

const sentence = (...args: Parameters<typeof watchContextParts>) =>
  watchContextParts(...args).flat().join(" ");

describe("watchContextParts", () => {
  it("reads as a sentence", () => {
    expect(sentence({ withCompanion: true, place: "home" }, "Amele")).toBe("With Amele at Home");
    expect(sentence({ withCompanion: true, place: "flight" }, "Amele")).toBe("With Amele on a Flight");
    expect(sentence({ withCompanion: false, place: "theatre" }, "Amele")).toBe("At Theatre");
    expect(sentence({ withCompanion: false, place: "flight" }, "Amele")).toBe("On a Flight");
    expect(sentence({ withCompanion: true, place: null }, "Amele")).toBe("With Amele");
    expect(sentence({ withCompanion: false, place: null }, "Amele")).toBe("");
  });
});
