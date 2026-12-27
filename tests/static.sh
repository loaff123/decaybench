#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
mkdir "$1"
cp .nojekyll LICENSE NOTICE.md index.html site.css engine.mjs app.mjs chart.mjs scenario.mjs report.mjs wav.mjs worker.mjs surrey.wav "$1/"
