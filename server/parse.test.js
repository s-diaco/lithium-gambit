import assert from "node:assert/strict";
import test from "node:test";
import { parseCard } from "./parse.js";

const whiteCard = `---
Date Added: "2026-12-11"
---
1st Move: \`1. Qh5\`
?
PGN:
\`\`\`
[SetUp "1"]
[FEN "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2"]

1. Qh5 Nc6 2. Bc4 Nf6 3. Qxf7#
\`\`\`
`;

const replyCard = `---
Date Added: "2026-12-01"
---
PGN:
\`\`\`
[SetUp "1"]
[FEN "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2"]

1. Qh5 {blunder Nc6: 0} 1... Nc6 {best} 2. Bc4 Nf6 *
\`\`\`
`;

test("the first move is the opponent's already-played move", () => {
  const card = parseCard(whiteCard, "puzzle 7.md");
  assert.equal(card.id, "7");
  assert.equal(card.userColor, "b");
  assert.equal(card.userMoves, 2);
  assert.deepEqual(
    card.steps.map((step) => step.actor),
    ["opp", "user", "opp", "user", "opp"],
  );
  assert.equal(card.steps[0].san, "Qh5");
  assert.equal(card.steps[1].san, "Nc6");
  assert.equal(card.steps.at(-1).san, "Qxf7#");
  assert.equal(JSON.stringify(card).includes("http"), false);
});

test("comments do not change who plays first", () => {
  const card = parseCard(replyCard, "chess puzzle 42.md");
  assert.equal(card.userColor, "b");
  assert.deepEqual(
    card.steps.map((step) => step.actor),
    ["opp", "user", "opp", "user"],
  );
  assert.equal(card.steps[1].san, "Nc6");
  assert.ok(card.steps[1].legal.some((move) => move.san === "Nc6"));
});

test("the position block is used when another fenced line comes first", () => {
  const card = parseCard(
    `1st Move:\n\`\`\`\n1. Qh5\n\`\`\`\n?\n\`\`\`\n[SetUp "1"]\n[FEN "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2"]\n1. Qh5 Nc6 *\n\`\`\``,
    "puzzle 8.md",
  );
  assert.equal(card.steps[0].san, "Qh5");
  assert.equal(card.userMoves, 1);
});

test("a repeated line after the result is ignored", () => {
  const card = parseCard(
    `PGN:\n[SetUp "1"]\n[FEN "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2"]\n1. Qh5 Nc6 *] 1. Qh5 Nc6 *\n`,
    "11.md",
  );
  assert.deepEqual(
    card.steps.map((step) => step.san),
    ["Qh5", "Nc6"],
  );
});

test("castling with check stays in the line", () => {
  const card = parseCard(
    `[FEN "Q1bkr3/p1p2Rpp/1p2p3/4q3/3b4/2N3Pn/PPP1B2P/R1B1K3 w Q - 1 17"]\n17. Qe4 Bxc3+ 18. bxc3 Qxe4 19. Bg5+ Nxg5 20. O-O-O+ Qd5 *\n`,
    "12.md",
  );
  assert.ok(card.steps.some((step) => step.san === "O-O-O+"));
});

test("side lines in parentheses are not the line to play", () => {
  const card = parseCard(
    `PGN:
\`\`\`
[SetUp "1"]
[FEN "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2"]

1. Qh5 (1. Nf3 Nc6) Nc6 *
\`\`\`
`,
    "9.md",
  );
  assert.deepEqual(
    card.steps.map((step) => step.san),
    ["Qh5", "Nc6"],
  );
});
