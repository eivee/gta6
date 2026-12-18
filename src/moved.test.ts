import { gzipSync } from "node:zlib";
import { expect, it } from "vitest";
import { unpack } from "./moved";

it("reads what the old site's page sends", async () => {
  const sent = { found: JSON.stringify(["hidden-package-001", "meteorite-283"]), lang: "pt" };
  const packed = gzipSync(JSON.stringify(sent)).toString("base64url");
  expect(await unpack(packed)).toEqual(sent);
});
