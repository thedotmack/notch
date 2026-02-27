#!/usr/bin/env bun
/**
 * notch — Schema-less CLI state machine.
 *
 * Append-only log of arbitrary key-value entries persisted to a JSON file.
 * No predefined schema — define your state on the fly from the command line.
 *
 * Usage:
 *   notch --field phase=planning --field step=1
 *   notch --field step=2 --field status=active
 *   notch --status
 *   notch --status --group-by phase
 *   notch --reset
 *   notch --state-file /tmp/custom.json --field x=1
 */

import { readFileSync, writeFileSync, existsSync, unlinkSync } from "fs";
import { resolve } from "path";
import { parseArgs } from "util";

// --- Types ---

type EntryValue = string | number | boolean | null;
type Entry = Record<string, EntryValue>;
interface State {
  log: Entry[];
}

// --- Parse CLI args ---

const { values } = parseArgs({
  options: {
    field: { type: "string", multiple: true },
    "state-file": { type: "string" },
    status: { type: "boolean", default: false },
    reset: { type: "boolean", default: false },
    "group-by": { type: "string" },
    help: { type: "boolean", default: false },
  },
  strict: true,
});

// --- Help ---

if (values.help) {
  console.log(`notch — Schema-less CLI state machine

Usage:
  notch --field key=value [--field key=value ...]   Append an entry
  notch --status                                    Dump full state as JSON
  notch --status --group-by <field>                 Dump state grouped by field
  notch --reset                                     Clear all state
  notch --help                                      Show this help

Options:
  --field key=value    Set a field on the entry (repeatable)
  --state-file <path>  Override state file location (default: ./notch_state.json)
  --status             Print full state log as JSON
  --group-by <field>   Group entries by a field value (use with --status)
  --reset              Delete state file and start fresh
  --help               Show this help message

Values are auto-parsed: "true"→boolean, "42"→number, "null"→null, else string.

Examples:
  notch --field phase=planning --field step=1
  notch --field step=2 --field done=true
  notch --status --group-by phase
  notch --reset`);
  process.exit(0);
}

// --- State file path ---

const stateFilePath = resolve(values["state-file"] ?? "notch_state.json");

// --- State I/O ---

function loadState(): State {
  if (existsSync(stateFilePath)) {
    return JSON.parse(readFileSync(stateFilePath, "utf-8"));
  }
  return { log: [] };
}

function saveState(state: State): void {
  writeFileSync(stateFilePath, JSON.stringify(state, null, 2));
}

function fail(message: string): never {
  console.error(`Error: ${message}`);
  process.exit(1);
}

// --- Parse a field value, auto-detecting type ---

function parseFieldValue(raw: string): EntryValue {
  if (raw === "true") return true;
  if (raw === "false") return false;
  if (raw === "null") return null;
  const asNumber = Number(raw);
  if (raw !== "" && !isNaN(asNumber)) return asNumber;
  return raw;
}

// --- Commands ---

if (values.reset) {
  if (existsSync(stateFilePath)) unlinkSync(stateFilePath);
  console.log(JSON.stringify({ status: "reset", stateFile: stateFilePath }));
  process.exit(0);
}

const state = loadState();

if (values.status) {
  const groupByField = values["group-by"];

  if (groupByField) {
    const groups: Record<string, Entry[]> = {};
    const ungrouped: Entry[] = [];

    for (const entry of state.log) {
      const key = entry[groupByField];
      if (key != null) {
        const groupKey = String(key);
        if (!groups[groupKey]) groups[groupKey] = [];
        groups[groupKey].push(entry);
      } else {
        ungrouped.push(entry);
      }
    }

    console.log(JSON.stringify({
      historyLength: state.log.length,
      groups,
      ...(ungrouped.length > 0 ? { ungrouped } : {}),
    }, null, 2));
  } else {
    console.log(JSON.stringify({
      historyLength: state.log.length,
      log: state.log,
      lastEntry: state.log.length > 0 ? state.log[state.log.length - 1] : null,
    }, null, 2));
  }

  process.exit(0);
}

// --- Append entry ---

const fields = values.field;
if (!fields || fields.length === 0) {
  fail("At least one --field key=value is required. Use --help for usage.");
}

const entry: Entry = {};
for (const f of fields) {
  const eqIndex = f.indexOf("=");
  if (eqIndex === -1) {
    fail(`Invalid field format: "${f}". Expected key=value.`);
  }
  const key = f.slice(0, eqIndex);
  const rawValue = f.slice(eqIndex + 1);
  if (!key) {
    fail(`Empty key in field: "${f}".`);
  }
  entry[key] = parseFieldValue(rawValue);
}

state.log.push(entry);
saveState(state);

console.log(JSON.stringify({
  entryIndex: state.log.length - 1,
  historyLength: state.log.length,
  entry,
}));
