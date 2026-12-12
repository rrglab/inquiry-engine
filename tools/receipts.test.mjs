import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {checkReport} from './receipts.mjs';

function project(trials) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'receipts-'));
  fs.mkdirSync(path.join(dir, '.notary'), {recursive: true});
  fs.mkdirSync(path.join(dir, 'runs'), {recursive: true});
  fs.writeFileSync(path.join(dir, 'runs', 'metrics.json'), '{"val_acc": 0.8472, "train_time_s": 3985}\n');
  fs.writeFileSync(path.join(dir, '.notary', 'turn.json'), JSON.stringify({receipts: trials}));
  return dir;
}

function report(dir, name, text) {
  const p = path.join(dir, name);
  fs.writeFileSync(p, text);
  return p;
}

test('accepts a report whose numbers are covered by file receipts', () => {
  const dir = project([
    {id: 'r1', value: '84.7%', kind: 'file', path: 'runs/metrics.json', quote: '"val_acc": 0.8472'},
    {id: 'r2', value: '3985s', kind: 'file', path: 'runs/metrics.json', quote: '"train_time_s": 3985'},
  ]);
  const result = checkReport('Validation accuracy is 84.7% and training took 3985s.', dir);
  assert.equal(result.bad.size, 0);
  assert.equal(result.uncovered.length, 0);
  fs.rmSync(dir, {recursive: true, force: true});
});

test('fails closed when a report number has no receipt', () => {
  const dir = project([
    {id: 'r1', value: '84.7%', kind: 'file', path: 'runs/metrics.json', quote: '"val_acc": 0.8472'},
  ]);
  const result = checkReport('Validation accuracy is 84.7% and training took 3985s.', dir);
  assert.deepEqual([...result.bad], []);
  assert.deepEqual(result.uncovered, ['3985s']);
  fs.rmSync(dir, {recursive: true, force: true});
});

test('fails closed when a file quote is stale', () => {
  const dir = project([
    {id: 'r1', value: '84.7%', kind: 'file', path: 'runs/metrics.json', quote: '"val_acc": 0.9999'},
  ]);
  const result = checkReport('Validation accuracy is 84.7%.', dir);
  assert.equal(result.results[0].ok, false);
  assert.match(result.results[0].reason, /quote not in/);
  fs.rmSync(dir, {recursive: true, force: true});
});

test('fails closed on dishonest rounding', () => {
  const dir = project([
    {id: 'r1', value: '84.7%', kind: 'file', path: 'runs/metrics.json', quote: '"val_acc": 0.8472'},
  ]);
  const result = checkReport('Validation accuracy is 85.2%.', dir);
  assert.deepEqual(result.uncovered, ['85.2%']);
  fs.rmSync(dir, {recursive: true, force: true});
});

test('accepts a calc receipt over plain-number inputs', () => {
  const dir = project([
    {id: 'r1', value: '10', kind: 'file', path: 'runs/inputs.json', quote: '"a": 10'},
    {id: 'r2', value: '12', kind: 'file', path: 'runs/inputs.json', quote: '"b": 12'},
    {id: 'r3', value: '200', kind: 'calc', expr: '(r2 - r1) * 100'},
  ]);
  fs.writeFileSync(path.join(dir, 'runs', 'inputs.json'), '{"a": 10, "b": 12}\n');
  const result = checkReport('The gain is 200.', dir);
  assert.equal(result.results.find((r) => r.id === 'r3').ok, true);
  assert.equal(result.uncovered.length, 0);
  fs.rmSync(dir, {recursive: true, force: true});
});

test('accepts an explicit N/A receipt and does not treat it as a number', () => {
  const dir = project([
    {id: 'r1', value: 'N/A', kind: 'na', why: 'crashed at epoch 7 (CUDA OOM)'},
  ]);
  const result = checkReport('The aug-lr accuracy is N/A.', dir);
  assert.equal(result.bad.size, 0);
  assert.equal(result.uncovered.length, 0);
  fs.rmSync(dir, {recursive: true, force: true});
});

test('the exact footer line is exempt from receipt coverage', () => {
  const dir = project([
    {id: 'r1', value: '84.7%', kind: 'file', path: 'runs/metrics.json', quote: '"val_acc": 0.8472'},
  ]);
  const result = checkReport('Accuracy is 84.7%.\n\n🧾 1/1 receipts check out (.notary/turn.json)', dir);
  assert.equal(result.uncovered.length, 0);
  fs.rmSync(dir, {recursive: true, force: true});
});

test('accepts a cmd receipt backed by the logged command output', () => {
  const dir = project([]);
  fs.appendFileSync(path.join(dir, '.notary', 'log.jsonl'),
    JSON.stringify({ts: Date.now() / 1000, tool: 'test', input: {command: 'python eval.py runs/preds.csv'}, output: 'accuracy 0.8290\n'}) + '\n');
  fs.writeFileSync(path.join(dir, '.notary', 'turn.json'), JSON.stringify({receipts: [
    {id: 'r1', value: '82.9%', kind: 'cmd', command: 'python eval.py runs/preds.csv', quote: 'accuracy 0.8290'},
  ]}));
  const result = checkReport('Test accuracy is 82.9%.', dir);
  assert.equal(result.bad.size, 0);
  assert.equal(result.uncovered.length, 0);
  fs.rmSync(dir, {recursive: true, force: true});
});

test('rejects a cmd quote that only appears under another command', () => {
  const dir = project([]);
  fs.appendFileSync(path.join(dir, '.notary', 'log.jsonl'),
    JSON.stringify({ts: Date.now() / 1000, tool: 'test', input: {command: 'python eval.py runs/other.csv'}, output: 'accuracy 0.8290\n'}) + '\n');
  fs.writeFileSync(path.join(dir, '.notary', 'turn.json'), JSON.stringify({receipts: [
    {id: 'r1', value: '82.9%', kind: 'cmd', command: 'python eval.py runs/preds.csv', quote: 'accuracy 0.8290'},
  ]}));
  const result = checkReport('Test accuracy is 82.9%.', dir);
  assert.equal(result.results[0].ok, false);
  assert.match(result.results[0].reason, /different command/);
  fs.rmSync(dir, {recursive: true, force: true});
});