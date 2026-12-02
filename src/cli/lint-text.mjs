#!/usr/bin/env node
// Run the deterministic slop linter on any text, e.g. feedback you got from another chatbot.
//   npm run lint-text -- path/to/feedback.txt
//   Get-Content feedback.txt | npm run lint-text
import { readFileSync } from 'node:fs';
import { lintCritique } from '../lint.mjs';
import { renderLint } from '../render.mjs';

const file = process.argv[2];
const text = file ? readFileSync(file, 'utf8') : readFileSync(0, 'utf8');
if (!text.trim()) { console.error('No text given. Pass a file path or pipe text in.'); process.exit(1); }

const lint = lintCritique(text);
console.log(renderLint(lint));
console.log(`Slop penalty: ${lint.penalty} (hard x3 + soft x1)`);
