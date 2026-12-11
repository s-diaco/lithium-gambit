import { Chess } from "chess.js";

function stripParens(s) {
  let out = "";
  let depth = 0;
  let brace = 0;
  for (const c of s) {
    if (brace) {
      out += c;
      if (c === "{") brace++;
      else if (c === "}") brace--;
      continue;
    }
    if (depth) {
      if (c === "(") depth++;
      else if (c === ")") depth--;
      continue;
    }
    if (c === "{") {
      brace = 1;
      out += c;
      continue;
    }
    if (c === "(") {
      depth = 1;
      continue;
    }
    out += c;
  }
  return out;
}

function idFromName(name) {
  const base = name.replace(/\.md$/i, "");
  const digits = base.match(/(\d+)\s*$/);
  return digits ? digits[1] : base;
}

function tokensOf(movetext) {
  const cleaned = stripParens(movetext)
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/\{[\s\S]*?\}/g, " ");
  const main = cleaned.split(/\s(?:\*|1-0|0-1|1\/2-1\/2)(?![A-Za-z0-9])/)[0];
  return main
    .replace(/\d+\.+(?:\.\.)?/g, " ")
    .split(/\s+/)
    .filter((token) =>
      /^(?:(?:O-O-O|O-O)[+#]?|[a-h](?:x[a-h])?[1-8](?:=[QRBN])?[+#]?|[KQRBN][a-h]?[1-8]?x?[a-h][1-8][+#]?)$/.test(token),
    );
}

function firstComment(movetext) {
  const text = stripParens(movetext).replace(/\s+/g, " ");
  const match = text.match(
    /(?:O-O-O|O-O|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?[+#]?)\s*\{([^}]*)\}/,
  );
  return match ? match[1] : "";
}

function pgnBlock(markdown) {
  const fences = [...markdown.matchAll(/```[^\n]*\n([\s\S]*?)```/g)].map((match) => match[1].trim());
  const fenced = fences.find((body) => /\[FEN\s+"/.test(body));
  if (fenced) return fenced;
  const lines = markdown.split("\n");
  const fenIndex = lines.findIndex((line) => /\[FEN\s+"/.test(line));
  if (fenIndex < 0) return null;
  let start = fenIndex;
  while (start > 0 && /^\[[A-Za-z][A-Za-z0-9_]*\s+"/.test(lines[start - 1].trim())) start -= 1;
  return lines.slice(start).join("\n");
}

function movetextOf(raw) {
  const lines = raw.split(/\n/);
  let index = 0;
  while (index < lines.length && (lines[index].trim() === "" || lines[index].trim().startsWith("["))) {
    index += 1;
  }
  while (index < lines.length && lines[index].trim() === "") index += 1;
  return lines.slice(index).join("\n").trim();
}

export function parseCard(markdown, filename) {
  const raw = pgnBlock(markdown);
  if (!raw) return null;
  const fen = (raw.match(/\[FEN\s+"([^"]+)"\]/) || [])[1];
  const movetext = movetextOf(raw);
  const tokens = tokensOf(movetext);
  if (!tokens.length) return null;

  let chess;
  try {
    chess = fen ? new Chess(fen) : new Chess();
  } catch {
    return null;
  }

  const steps = [];
  for (const token of tokens) {
    const fenBefore = chess.fen();
    const color = chess.turn();
    let move;
    try {
      move = chess.move(token);
    } catch {
      return null;
    }
    if (!move) return null;
    steps.push({
      san: move.san,
      from: move.from,
      to: move.to,
      promotion: move.promotion || null,
      fenBefore,
      fenAfter: chess.fen(),
      color,
    });
  }

  const setupError = /\b(blunder|mistake|inaccuracy)\b/i.test(firstComment(movetext));
  const userColor = setupError ? (steps[0].color === "w" ? "b" : "w") : steps[0].color;

  for (const step of steps) {
    step.actor = step.color === userColor ? "user" : "opp";
    if (step.actor === "user") {
      const probe = new Chess(step.fenBefore);
      step.legal = probe.moves({ verbose: true }).map((m) => ({
        from: m.from,
        to: m.to,
        san: m.san,
        promotion: m.promotion || null,
      }));
    }
    delete step.color;
  }

  const added = (markdown.match(/Date Added:\s*"([^"]+)"/) || [])[1] || "";
  return {
    id: idFromName(filename),
    added,
    userColor,
    userMoves: steps.filter((step) => step.actor === "user").length,
    steps,
  };
}
