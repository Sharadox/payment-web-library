import { expect, test } from "vitest";
import { checkHeadingDescriptions } from "@sharadox/interface-web-library/heading-description-check";

test("every titled card of these screens says what it is (the owner's rule for applications)", () => {
  expect(checkHeadingDescriptions("source")).toEqual([]);
});
