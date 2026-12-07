// Regenerates data/questions.js from the question spreadsheet.
//
// Run with: node scripts/importQuestionsFromCsv.js
//
// Source of truth is "Climate Questions MASTER SHEET.csv" in the project root
// (exported from the master sheet as CSV). This script fully rewrites
// data/questions.js every time, so never hand-edit that file — edit the sheet
// and re-run this instead.
//
// QUESTION IDs: the sheet's "ID" column is each question's permanent identity.
// Player stats in Supabase (question_attempts.question_id) point at these
// numbers, so:
//   - fixing wording / choices / category / difficulty: keep the same ID
//   - new question: give it the next unused number
//   - deleted question: never reuse its number
//   - never renumber existing rows
// The script refuses to run if an ID is blank, not a whole number, or repeated.
//
// Rows that aren't ready yet (difficulty "---"/blank, or category
// "Uncategorized"/blank/unknown) are skipped and listed in the output, not errors.
//
// VISUALS: the sheet's "Visuals" column names an image in assets/visuals/.
// They're matched loosely (see visualKey): case, a trailing ".png", and "%"
// vs "_" don't matter, so "20%" in the sheet finds assets/visuals/20_.png.
// The script also writes data/visuals.js, the list of images the app bundles.
// A visual it can't find is a warning, not an error — that question just
// shows no image.

const fs = require("fs");
const path = require("path");

const CSV_PATH = path.join(__dirname, "../Climate Questions MASTER SHEET.csv");
const OUTPUT_PATH = path.join(__dirname, "../data/questions.js");
const VISUALS_DIR = path.join(__dirname, "../assets/visuals");
const VISUALS_OUTPUT_PATH = path.join(__dirname, "../data/visuals.js");

// Image types the app's bundler accepts. The extension must be lowercase in
// the actual filename (".PNG" isn't recognised as an image when bundling).
const IMAGE_EXTS = [".png", ".jpg", ".jpeg"];

// Turns a sheet cell or an image filename into the same comparable key:
// "20%" -> "20_", "Ice time capsule.png" -> "ice_time_capsule", "heat" -> "heat".
function visualKey(name) {
  let s = name.trim().toLowerCase();
  const ext = path.extname(s);
  if (IMAGE_EXTS.includes(ext)) s = s.slice(0, -ext.length);
  return s.replace(/[^a-z0-9.-]/g, "_");
}

// Map of key -> actual filename for every image in assets/visuals/.
function loadVisualFiles(warnings) {
  const files = {};
  if (!fs.existsSync(VISUALS_DIR)) return files;
  for (const file of fs.readdirSync(VISUALS_DIR)) {
    const ext = path.extname(file);
    if (!IMAGE_EXTS.includes(ext.toLowerCase())) continue; // .DS_Store etc.
    if (ext !== ext.toLowerCase()) {
      warnings.push(
        `assets/visuals/${file}: rename so the extension is lowercase ("${ext.toLowerCase()}")`,
      );
      continue;
    }
    const key = visualKey(file);
    if (files[key]) {
      warnings.push(
        `assets/visuals/${file} and ${files[key]} both match "${key}" — keep only one`,
      );
      continue;
    }
    files[key] = file;
  }
  return files;
}

// Sheet category label -> key used in the app (must match constants/categories.js).
const CATEGORY_KEYS = {
  Energy: "energy",
  Transportation: "transportation",
  "Food & Agriculture": "foodAgriculture",
  "Built Environments": "builtEnvironment",
  "Circular Economy": "circularEconomy",
  Fundamentals: "fundamentals",
  "Science/Biodiversity": "scienceBiodiversity",
  Science: "scienceBiodiversity", // merged into Science/Biodiversity
  "Pop Culture": "popCulture",
};

// Column headers, matched by how they start so small wording tweaks in the
// sheet's headers don't break the import.
const COLUMNS = {
  id: "ID",
  question: "Question",
  a: "Choice A",
  b: "Choice B",
  c: "Choice C",
  d: "Choice D",
  correct: "Correct choice",
  source: "Source",
  category: "Category",
  difficulty: "Difficulty",
  visuals: "Visuals",
  explanation: "Brief explanation",
};

// Minimal CSV parser: handles quoted fields containing commas, newlines and
// doubled quotes (""), which the sheet's long explanation cells need.
function parseCSV(text) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') {
        inQuotes = false;
      } else {
        field += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (c !== "\r") {
      field += c;
    }
  }
  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function normalizeDifficulty(raw) {
  const v = (raw || "").trim().toLowerCase();
  if (v === "easy") return "Easy";
  if (v === "medium") return "Medium";
  if (v === "hard") return "Hard";
  return null;
}

// "https://www.epa.gov/gmi/..." -> "epa.gov" (shown as "Source: epa.gov").
function sourceNameFromUrl(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

function main() {
  if (!fs.existsSync(CSV_PATH)) {
    console.error(`Can't find ${path.basename(CSV_PATH)} in the project root.`);
    process.exit(1);
  }
  const text = fs.readFileSync(CSV_PATH, "utf8").replace(/^﻿/, "");
  const [header, ...body] = parseCSV(text);

  const col = {};
  for (const [key, prefix] of Object.entries(COLUMNS)) {
    const idx = header.findIndex((h) => h.trim().startsWith(prefix));
    if (idx === -1) {
      console.error(`Missing column starting with "${prefix}" in the sheet.`);
      process.exit(1);
    }
    col[key] = idx;
  }

  const errors = [];
  const skipped = [];
  const visualWarnings = [];
  const visualFiles = loadVisualFiles(visualWarnings);
  const usedVisuals = new Set();
  const seenIds = new Map();
  const byCategory = {};

  body.forEach((cells, i) => {
    const line = i + 2; // spreadsheet row number (header is row 1)
    const get = (key) => (cells[col[key]] || "").trim();
    if (cells.every((c) => !c.trim())) return; // fully blank row

    const idRaw = get("id");
    if (!/^\d+$/.test(idRaw)) {
      errors.push(`Row ${line}: ID "${idRaw}" is blank or not a whole number`);
      return;
    }
    const id = Number(idRaw);
    if (seenIds.has(id)) {
      errors.push(
        `Row ${line}: ID ${id} is already used on row ${seenIds.get(id)}`,
      );
      return;
    }
    seenIds.set(id, line);

    const difficulty = normalizeDifficulty(get("difficulty"));
    const categoryLabel = get("category");
    const category = CATEGORY_KEYS[categoryLabel];
    if (!difficulty || !category) {
      const why = [
        !difficulty && `difficulty "${get("difficulty") || "blank"}"`,
        !category && `category "${categoryLabel || "blank"}"`,
      ].filter(Boolean);
      skipped.push(`ID ${id}: ${why.join(", ")}`);
      return;
    }

    const options = ["a", "b", "c", "d"].map(get);
    const correct = Number(get("correct"));
    if (options.some((o) => !o)) {
      errors.push(`ID ${id}: has a blank answer choice`);
      return;
    }
    if (!Number.isInteger(correct) || correct < 0 || correct > 3) {
      errors.push(`ID ${id}: correct choice "${get("correct")}" isn't 0-3`);
      return;
    }
    if (!get("question")) {
      errors.push(`ID ${id}: question text is blank`);
      return;
    }

    let visual = null;
    if (get("visuals")) {
      const key = visualKey(get("visuals"));
      if (visualFiles[key]) {
        visual = key;
        usedVisuals.add(key);
      } else {
        visualWarnings.push(
          `ID ${id}: no image in assets/visuals/ matches "${get("visuals")}"`,
        );
      }
    }

    const sourceUrl = get("source").startsWith("http") ? get("source") : null;
    (byCategory[category] ||= []).push({
      id,
      question: get("question"),
      options,
      correct,
      difficulty,
      explanation: get("explanation") || null,
      source: sourceUrl ? sourceNameFromUrl(sourceUrl) : get("source") || null,
      sourceUrl,
      visual,
      category,
    });
  });

  if (errors.length) {
    console.error("Import stopped — fix these in the sheet and re-export:\n");
    errors.forEach((e) => console.error("  - " + e));
    console.error("\ndata/questions.js was NOT changed.");
    process.exit(1);
  }

  for (const list of Object.values(byCategory))
    list.sort((a, b) => a.id - b.id);
  fs.writeFileSync(OUTPUT_PATH, render(byCategory));
  fs.writeFileSync(
    VISUALS_OUTPUT_PATH,
    renderVisuals(usedVisuals, visualFiles),
  );

  // Summary
  const all = Object.values(byCategory).flat();
  const count = (pred) => all.filter(pred).length;
  console.log(`Wrote ${all.length} questions to data/questions.js\n`);
  for (const d of ["Easy", "Medium", "Hard"]) {
    console.log(`  ${d.padEnd(7)} ${count((q) => q.difficulty === d)}`);
  }
  console.log("");
  for (const [cat, list] of Object.entries(byCategory)) {
    console.log(`  ${cat.padEnd(20)} ${list.length}`);
  }
  console.log(
    `\n  Missing explanation: ${count((q) => !q.explanation)}` +
      `   Missing source: ${count((q) => !q.sourceUrl)}` +
      `   With a visual: ${count((q) => q.visual)}`,
  );
  if (skipped.length) {
    console.log(`\nSkipped ${skipped.length} rows that aren't ready yet:`);
    skipped.forEach((s) => console.log("  - " + s));
  }
  const unused = Object.keys(visualFiles).filter((k) => !usedVisuals.has(k));
  if (unused.length) {
    console.log(
      `\nImages no question uses yet: ${unused.map((k) => visualFiles[k]).join(", ")}`,
    );
  }
  if (visualWarnings.length) {
    console.log(
      `\nVisual warnings (these questions show no image until fixed):`,
    );
    visualWarnings.forEach((w) => console.log("  - " + w));
  }
}

// data/visuals.js: one require() per image. The bundler only packages images
// it can see written out in full like this, so the app can't build a path
// from a variable at runtime — it looks the image up in this list instead.
function renderVisuals(usedVisuals, visualFiles) {
  const lines = [...usedVisuals]
    .sort()
    .map(
      (key) =>
        `  ${JSON.stringify(key)}: require(${JSON.stringify(`../assets/visuals/${visualFiles[key]}`)}),`,
    );
  return `// GENERATED FILE — do not edit by hand.
// Written by scripts/importQuestionsFromCsv.js from the sheet's Visuals column.
// Maps each question's \`visual\` key to its bundled image.

export const VISUALS = {
${lines.join("\n")}
};
`;
}

function render(byCategory) {
  const str = (v) => (v === null ? "null" : JSON.stringify(v));
  const blocks = Object.entries(byCategory).map(([cat, list]) => {
    const items = list.map(
      (q) => `    {
      id: ${q.id},
      question: ${str(q.question)},
      options: [
${q.options.map((o) => `        ${str(o)},`).join("\n")}
      ],
      correct: ${q.correct},
      difficulty: ${str(q.difficulty)},
      explanation: ${str(q.explanation)},
      source: ${str(q.source)},
      sourceUrl: ${str(q.sourceUrl)},
      visual: ${str(q.visual)},
      category: ${str(q.category)},
    },`,
    );
    return `  ${cat}: [\n${items.join("\n")}\n  ],`;
  });

  return `// GENERATED FILE — do not edit by hand.
// Edit "Climate Questions MASTER SHEET.csv" and run:
//   node scripts/importQuestionsFromCsv.js
//
// Question ids are permanent and unique across ALL categories (they come from
// the sheet's ID column). Player stats are stored by id, so never reuse one.

export const questions = {
${blocks.join("\n\n")}
};

// Helper functions for managing questions
export const getQuestionsByCategory = (category) => {
  return questions[category] || [];
};

export const getQuestionById = (category, id) => {
  const categoryQuestions = getQuestionsByCategory(category);
  return categoryQuestions.find((q) => q.id === id) || null;
};

// Get total question count
export const getTotalQuestionCount = () => {
  return Object.values(questions).reduce(
    (total, category) => total + category.length,
    0,
  );
};

// Get question count by category
export const getQuestionCountByCategory = (category) => {
  return questions[category] ? questions[category].length : 0;
};

export const getShuffledQuestionsByDifficulty = (difficulty) => {
  const pool = Object.values(questions)
    .flat()
    .filter((q) => q.difficulty === difficulty);
  // Fisher-Yates shuffle: swap each item with a random earlier one
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool;
};
`;
}

main();
