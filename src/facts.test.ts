import { describe, expect, it } from "vitest";
import { splitChallenge, splitFacts } from "./facts";

describe("splitFacts", () => {
  it("takes known labels out of the prose, in order", () => {
    expect(splitFacts("Large bank with marked bills on site.; Robbery: Vault; Take value: $75,000 - $135,000")).toEqual(
      {
        text: "Large bank with marked bills on site.",
        facts: [
          ["Robbery", "Vault"],
          ["Take value", "$75,000 - $135,000"],
        ],
      },
    );
  });

  it("leaves unknown labels and plain semicolons in the prose", () => {
    expect(splitFacts("Walk through the door: it opens; then go left")).toEqual({
      text: "Walk through the door: it opens; then go left",
      facts: [],
    });
  });

  it("returns empty prose when the description is only facts", () => {
    expect(splitFacts("Code: 2727")).toEqual({ text: "", facts: [["Code", "2727"]] });
  });
});

describe("splitChallenge", () => {
  it("splits a stunt jump's challenge off, in English or the translated label", () => {
    expect(splitChallenge("Challenge: Land a double backflip.")).toEqual({
      text: "",
      challenge: "Land a double backflip.",
    });
    expect(splitChallenge("Défi : réussir un double salto arrière.", "Défi")).toEqual({
      text: "",
      challenge: "réussir un double salto arrière.",
    });
  });

  it("leaves other prose alone", () => {
    expect(splitChallenge("Challenges nearby: none")).toEqual({ text: "Challenges nearby: none" });
    expect(splitChallenge("Next to a trailer.", "Défi")).toEqual({ text: "Next to a trailer." });
  });
});
