#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
node cli.mjs
if node cli.mjs --json NOTICE.md; then exit 1; fi
node tests/check.mjs
OPENBLAS_NUM_THREADS=1 "${PYTHON:-python3}" -B tests/reference.py
node tests/benchmark.mjs
if [ "${BROWSER_TESTS:-0}" = 1 ]; then node tests/browser.cjs; fi
