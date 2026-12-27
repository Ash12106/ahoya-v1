import assert from "node:assert/strict";
import test from "node:test";

import { extractDateOfBirth, extractName } from "../lib/id-ocr-parser.mjs";

test("extracts an Indian day-first DOB only when it follows an explicit DOB label", () => {
  assert.equal(extractDateOfBirth("Name: Asha Rao\nDOB: 07/09/2002"), "2002-09-07");
});

test("does not infer a DOB from an unlabeled date", () => {
  assert.equal(extractDateOfBirth("Date: 07/09/2002"), null);
});

test("rejects conflicting DOB candidates", () => {
  assert.equal(extractDateOfBirth("DOB: 07/09/2002\nDate of Birth: 08/09/2002"), null);
});

test("rejects impossible dates", () => {
  assert.equal(extractDateOfBirth("Date of Birth: 31/02/2002"), null);
});

test("extracts only a name explicitly labeled as a name", () => {
  assert.equal(extractName("Name\nAsha Rao\nFather: Ravi Rao"), "Asha Rao");
  assert.equal(extractName("Father: Ravi Rao"), null);
});
