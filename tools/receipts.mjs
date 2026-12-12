#!/usr/bin/env node
// receipts.mjs — a receipt for every number in an inquiry report.
//
// Language adaptation of the upstream Apache-2.0 Notary skill
// (Shubhamsaboo/awesome-llm-apps @ 8d0e5935981dc6f65842d5c6c734ce42f6e47c75,
// agent_skills/notary/scripts/notary.py). The upstream Python tool remains the
// reference implementation; this Node version implements the same receipt
// contract for the inquiry-engine pipeline: file quotes, logged command output,
// calculations, user statements and explicit N/A. No receipt, no number.
//
// Standard library only. Offline. Writes only the explicit .notary/ directory.

import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

export const DIRNAME = '.notary';
const FOOTER = /^\s*🧾\s*\d+\s*\/\s*\d+\s+receipts?\s+check\s*out.*$/;
const STRIP = [
  /```.*?```/gs,
  /`[^`\n]*`/g,
  /\]\([^)]*\)/g,
  /https?:\/\/\S+/g,
  /\b[\w./\-]+\.\w+:\d+(?:-\d+)?\b/g,
  /\b\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?)?\b/g,
  /\b\d{1,2}:\d{2}(?::\d{2})?\b/g,
  /\bv?\d+\.\d+\.\d+[\w.-]*\b/g,
  /\bv\d+(?:\.\d+)?\b/gi,
  /^\s*(?:#+\s*)?\d+[.)]\s/gm,
  /(?:^|\s)(?:step|phase|option|section|rule|round|part|figure|fig\.|table|line|lines|issue|pr)\s*\d+/gi,
];

const UNIT_ALT = 'ms|min|s|h|GiB|MiB|KiB|TB|GB|MB|KB|x|k|K|M';
const NUMBER = new RegExp(
  '(?<![\\w.])' +
  '([-+−]?)(\\d{1,3}(?:,\\d{3})+|\\d+)(\\.\\d+)?(?:[eE]([-+]?\\d+))?(%\\s?)?' +
  `((?:${UNIT_ALT}))?(?:\\s*\\/\\s*(\\d+)(?![\\d.]))?(?![\\w])`,
  'g',
);

export function normalize(s) {
  return String(s ?? '').replace(/\s+/g, ' ').trim();
}

export function numbers(text, strongOnly = false) {
  let clean = String(text ?? '').replace(FOOTER, ' ');
  for (const rx of STRIP) clean = clean.replace(rx, ' ');
  const out = [];
  NUMBER.lastIndex = 0;
  let m;
  while ((m = NUMBER.exec(clean))) {
    const sign = m[1] === '−' ? '-' : m[1];
    const whole = m[2].replace(/,/g, '');
    const frac = m[3] || '';
    const exp = m[4] ? `e${m[4]}` : '';
    const value = Number(`${sign}${whole}${frac}${exp}`);
    if (!Number.isFinite(value)) continue;
    if (m[7]) {
      out.push({raw: m[0], value: null, isPct: false, decimals: null,
                fraction: true, numerator: Number(whole), denominator: Number(m[7])});
      continue;
    }
    const isPct = Boolean(m[5]);
    const decimals = m[3] ? m[3].length - 1 - (m[4] ? Number(m[4]) : 0) : null;
    const strong = Boolean(m[3] || m[4] || isPct || m[2].includes(',') ||
                          Math.abs(value) >= 100 || value === 0);
    if (strongOnly && !strong) continue;
    out.push({raw: m[0], value, isPct, decimals, fraction: false});
  }
  return out;
}

export function parseValue(raw) {
  const s = String(raw ?? '').trim().replace(/−/g, '-');
  if (/^(n\/a|na|unknown)$/i.test(s)) return null;
  const frac = /^([-+]?\d+(?:,\d{3})+|\d+)\s*\/\s*(\d+)$/.exec(s);
  if (frac) {
    return {numerator: Number(frac[1].replace(/,/g, '')), denominator: Number(frac[2]), fraction: true};
  }
  const m = /^([-+]?\d+(?:,\d{3})+|\d+)(?:\.(\d+))?((?:e[-+]?\d+)?)\s*(%?)\s*(.*)$/.exec(s);
  if (!m) return null;
  const value = Number(`${m[1].replace(/,/g, '')}${m[2] ? '.' + m[2] : ''}${m[3] || ''}`);
  if (!Number.isFinite(value)) return null;
  return {value, isPct: Boolean(m[4]), decimals: m[2] ? m[2].length : null,
          unit: m[5] ? m[5].trim() : null, fraction: false};
}

function sameNumber(a, b) {
  if (a.fraction || b.fraction) return false;
  const tol = (x) => (x.decimals === null ? 1e-9 : 1.5 * 10 ** -x.decimals);
  if (a.isPct && b.isPct) return Math.abs(a.value - b.value) <= tol(b);
  if (a.isPct || b.isPct) {
    const av = a.isPct ? a.value / 100 : a.value;
    const bv = b.isPct ? b.value / 100 : b.value;
    return Math.abs(av - bv) <= tol(b);
  }
  if (b.decimals === null) return Math.abs(a.value - b.value) < 1e-9;
  return Math.abs(a.value - b.value) <= tol(b);
}

export function quoteSupports(quote, parsed, rawValue) {
  if (parsed.fraction) {
    const toks = quote.replace(/,/g, '').match(/\d+/g) || [];
    return toks.includes(String(parsed.numerator)) && toks.includes(String(parsed.denominator));
  }
  const target = parseValue(rawValue);
  if (!target) return false;
  return numbers(quote).some((n) => (n.fraction && n.numerator === target.numerator &&
    n.denominator === target.denominator) ||
    (!n.fraction && sameNumber(n, target)));
}

function logEntries(dir) {
  const out = [];
  for (const name of ['log.jsonl', 'log.1.jsonl']) {
    const p = path.join(dir, DIRNAME, name);
    if (!fs.existsSync(p)) continue;
    for (const line of fs.readFileSync(p, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try {
        const row = JSON.parse(line);
        const input = row.input && typeof row.input === 'object' ? row.input : {};
        out.push({output: normalize(row.output ?? ''), ts: Number(row.ts ?? 0),
                  command: normalize(input.command ?? '')});
      } catch { /* skip malformed lines */ }
    }
  }
  return out;
}

function walk(root) {
  const out = [];
  const stack = [root];
  while (stack.length) {
    const d = stack.pop();
    for (const e of fs.readdirSync(d, {withFileTypes: true})) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) stack.push(p);
      else out.push(p);
    }
  }
  return out;
}

function changedSince(dir, command, ts) {
  const changed = [];
  const tokens = command.match(/[^\s'"|;&<>]+/g) || [];
  for (const tok of tokens) {
    const p = path.isAbsolute(tok) ? tok : path.join(dir, tok);
    if (!fs.existsSync(p) || path.resolve(p) === path.resolve(dir)) continue;
    const files = fs.statSync(p).isDirectory() ? walk(p).slice(0, 500) : [p];
    if (files.some((f) => !f.startsWith(path.join(dir, DIRNAME)) &&
        fs.statSync(f).mtimeMs > ts * 1000)) changed.push(tok);
  }
  return changed;
}

export function verifyReceipt(receipt, dir, transcript = null) {
  const kind = receipt.kind;
  const parsed = parseValue(receipt.value);
  if (kind === 'na') {
    return parsed === null && Boolean(receipt.why)
      ? {ok: true, reason: ''}
      : {ok: false, reason: 'na receipt needs value N/A and a why'};
  }
  if (!parsed) return {ok: false, reason: 'value N/A needs kind na'};
  try {
    if (kind === 'file') {
      const p = path.join(dir, receipt.path);
      if (!fs.existsSync(p)) return {ok: false, reason: `file not found: ${receipt.path}`};
      const body = normalize(fs.readFileSync(p, 'utf8'));
      if (!body.includes(normalize(receipt.quote)))
        return {ok: false, reason: `quote not in ${receipt.path} (changed, or never there)`};
      if (!quoteSupports(receipt.quote, parsed, receipt.value))
        return {ok: false, reason: `${receipt.value} is not a rounding of any number in the quote`};
      return {ok: true, reason: ''};
    }
    if (kind === 'cmd') {
      const logs = logEntries(dir);
      const quote = normalize(receipt.quote);
      const found = logs.filter((r) => r.output.includes(quote));
      const hits = found.filter((r) => r.command === normalize(receipt.command));
      if (!hits.length)
        return {ok: false, reason: found.length ? 'quote is only in the output of a different command' : 'quote not found in any logged tool output'};
      const row = hits[hits.length - 1];
      if (!quoteSupports(row.output, parsed, receipt.value))
        return {ok: false, reason: `${receipt.value} is not a rounding of any number in the quote`};
      const stale = changedSince(dir, row.command, row.ts);
      if (stale.length) return {ok: false, reason: `expired: ${stale.join(', ')} changed after this output was produced; re-run it`};
      return {ok: true, reason: ''};
    }
    if (kind === 'calc') {
      const ids = [...String(receipt.expr).matchAll(/\b([A-Za-z_]\w*)\b/g)].map((m) => m[1]);
      const env = {};
      for (const id of ids) {
        const r = receipt.__byId?.[id];
        if (!r) return {ok: false, reason: `calc references unknown receipt ${id}`};
        const p = parseValue(r.value);
        if (!p || p.fraction) return {ok: false, reason: `calc input ${id} is not a plain number`};
        env[id] = p.value;
      }
      if (!/^[\sA-Za-z0-9_+\-*/().]+$/.test(receipt.expr))
        return {ok: false, reason: 'not allowed in calc'};
      // eslint-disable-next-line no-eval
      const value = Function(...Object.keys(env), `"use strict"; return (${receipt.expr});`)(...Object.values(env));
      if (!Number.isFinite(value)) return {ok: false, reason: 'calc did not produce a finite number'};
      return Math.abs(value - parsed.value) <= Math.abs(parsed.value) * 1e-9 + 1e-12
        ? {ok: true, reason: ''}
        : {ok: false, reason: `calc is ${value}, receipt says ${receipt.value}`};
    }
    if (kind === 'user') {
      if (!transcript) return {ok: false, reason: 'user receipt needs a transcript; unchecked otherwise'};
      if (!normalize(transcript).includes(normalize(receipt.quote)))
        return {ok: false, reason: 'quote not found in the user transcript'};
      return {ok: true, reason: ''};
    }
    return {ok: false, reason: `unknown receipt kind: ${kind}`};
  } catch (err) {
    return {ok: false, reason: err.message};
  }
}

export function checkReport(message, dir, {all = false, transcript = null} = {}) {
  const turnPath = path.join(dir, DIRNAME, 'turn.json');
  let receipts = [];
  if (fs.existsSync(turnPath)) {
    try {
      receipts = JSON.parse(fs.readFileSync(turnPath, 'utf8')).receipts ?? [];
    } catch (err) {
      return {results: [], bad: new Set(['turn.json']), uncovered: [], error: `broken turn.json: ${err.message}`};
    }
  }
  const byId = {};
  for (const r of receipts) if (r && typeof r.id === 'string') byId[r.id] = r;
  const results = [];
  const bad = new Set();
  for (const r of receipts) {
    const check = verifyReceipt({...r, __byId: byId}, dir, transcript ? fs.readFileSync(transcript, 'utf8') : null);
    results.push({...r, ok: check.ok, reason: check.reason});
    if (!check.ok) bad.add(r.id);
  }
  const uncovered = [];
  for (const n of numbers(message, !all)) {
    if (n.fraction) continue;
    const matched = receipts.find((r) => {
      if (bad.has(r.id) || r.kind === 'na') return false;
      const p = parseValue(r.value);
      return p && !p.fraction && !p.isPct === !n.isPct && sameNumber(n, p);
    });
    if (!matched) uncovered.push(n.raw);
  }
  return {results, bad, uncovered};
}

export function runCommand(command) {
  const proc = spawnSync(command, {shell: true, encoding: 'utf8'});
  const output = `${proc.stdout ?? ''}${proc.stderr ?? ''}`;
  const dir = process.cwd();
  fs.mkdirSync(path.join(dir, DIRNAME), {recursive: true});
  fs.appendFileSync(path.join(dir, DIRNAME, 'log.jsonl'),
    JSON.stringify({ts: Date.now() / 1000, tool: 'receipts-run', input: {command}, output}) + '\n');
  process.stdout.write(proc.stdout ?? '');
  process.stderr.write(proc.stderr ?? '');
  return proc.status ?? 1;
}

function main(argv) {
  const [cmd, ...rest] = argv;
  if (cmd === 'run') {
    const i = rest.indexOf('--');
    const command = (i >= 0 ? rest.slice(i + 1) : rest).join(' ');
    if (!command) { console.error('usage: receipts.mjs run -- <command>'); return 2; }
    return runCommand(command);
  }
  if (cmd === 'check') {
    const get = (flag, fallback = undefined) => {
      const i = rest.indexOf(flag);
      return i >= 0 ? rest[i + 1] : fallback;
    };
    const messagePath = get('--message');
    const dir = get('--dir') ?? process.cwd();
    const all = rest.includes('--all');
    const transcript = get('--transcript');
    if (!messagePath) { console.error('usage: receipts.mjs check --message <file> --dir <project>'); return 2; }
    const result = checkReport(fs.readFileSync(messagePath, 'utf8'), dir, {all, transcript});
    if (result.error) { console.error(result.error); return 2; }
    const tag = {true: 'ok ', false: 'BAD', undefined: '?? '};
    for (const r of result.results) {
      console.log(`${tag[r.ok]} ${String(r.id).padStart(4)} ${String(r.value).padStart(10)}  ${String(r.kind).padEnd(4)} ${String(r.path ?? r.command ?? r.expr ?? r.why ?? '').slice(0, 60)}${r.reason ? `  <- ${r.reason}` : ''}`);
    }
    for (const id of result.bad) if (!result.results.some((r) => r.id === id)) console.log(`BAD ${id}  broken receipt`);
    for (const raw of result.uncovered) console.log(`UNCOVERED ${raw}`);
    const ok = result.bad.size === 0 && result.uncovered.length === 0;
    console.log(`\n🧾 ${result.results.length - result.bad.size}/${result.results.length} receipts check out` +
      (result.uncovered.length ? `, ${result.uncovered.length} uncovered numbers` : ''));
    return ok ? 0 : 1;
  }
  console.error('usage: receipts.mjs run -- <command> | check --message <file> --dir <project>');
  return 2;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  process.exit(main(process.argv.slice(2)));
}