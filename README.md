# DecayBench

[Explore the decay curves · 在线体验](https://loaff123.github.io/decaybench/)

A room response that gives **0.205 s** can appear to last **7.43 s** after adding a quiet noise floor. DecayBench shows where that extra time comes from and when to withhold an estimate.

[简体中文](#简体中文) · [Methods and tests](REPORT.md) · [Measured data and attribution](NOTICE.md)

## Try the measured example

With Node.js 22.12 or later, run one command offline. No package installation is needed.

```sh
node cli.mjs
```

```text
Surrey IoSR · front centre | channel 1 | 48000 Hz | keep 100% | added noise −40 dB
Broadband decay | full tail | corrected | fit check
T20 | 7.4322 | 0.2034 | pass
T30 | 5.9781 | withheld | margin
Seconds extrapolated to 60 dB. Full tail is an unchecked comparison.
Measured BRIR adapted from Jon Francombe (2017), doi:10.15126/surreydata.00813511, CC BY 4.0.
```

The source is a measured binaural impulse response. The added noise is simulated. Turn it off to recover the original recording, which has its own residual noise. The left channel's checked T20 on the original is 0.2049 s. Its true broadband reverberation time is unknown.

### Explore the curves

Run `python3 -m http.server 8000 --bind 127.0.0.1` from this directory and open <http://127.0.0.1:8000/>. Use a current browser with module workers. A direct file URL may block the worker.

1. Select **Full length**. The orange curve integrates the remaining noise all the way to the end. The solid curve stops near the estimated noise intersection and includes a model of the missing tail.
2. Choose **T30**. It needs 10 dB more decay than T20. At the default noise level the deeper fit gets too close to the noise floor.
3. Choose **Run 11 levels**. Select any row to inspect both curves. Moving the noise slider right adds less noise. Change the retained duration to test a shorter recording. Use the arrow keys over the graph to move by one block, Shift + arrow for ten, Home and End for the visible extremes.
4. Try the simulated 0.8 s response, or **Open WAV** with your own deconvolved response. Imports start without extra noise. Export a plot as SVG, the curves as CSV or diagnostics and the latest sweep as JSON. Calculations run locally. Refresh clears the session.

The timing figures describe a single channel at one position. Use the raw baseline and subtraction-only comparison to challenge the corrected result. Even a passing fit can be biased by a changing background, strong reflections or multiple decay rates. A more uniform noise floor can make an original failure pass. Check the original and the residuals before interpreting any change.

### Analyse another response

```sh
node cli.mjs --demo surrey.wav 1 off 100
node cli.mjs --json surrey.wav 1 40 100 > fit.json
node cli.mjs --csv surrey.wav 1 40 100 > curves.csv
```

Arguments after the file select channel (1 or 2), added noise attenuation (off or 10–90 integer dB below the first ten analysis blocks), and retained length (10–100 integer percent from the beginning). The browser slider covers 20–65 dB. When a path is supplied, noise defaults to off. Seed 3023 is fixed for the challenge. The CLI JSON describes one run. The browser also exports the unmodified comparison and any current sweep. Use only entries marked `accepted: true` in `summary.fits` as candidate readings. Missing fits are null. Invalid inputs exit with an error. A withheld estimate is a successful diagnostic.

Use one impulse response per file, mono or stereo RIFF/WAVE, 8–192 kHz, 0.12–20 seconds, up to 32 MiB. Supported encodings are PCM 16/24/32 and IEEE float32 within ±1, with ordinary 16-byte format headers or 18 bytes with zero extension. Compressed, extensible and RF64 files are unsupported. At least 0.1 s of complete blocks must remain from the analysis start. The highest absolute peak sets the time reference. Ordinary speech, music and raw sweep recordings are unsuitable. No microphone access, audio uploads or playback. Exports include derived energy data. Check them before sharing.

## Reproduce

See [release gates](ACCEPTANCE.md), [synthetic trials](results.json), [independent numerical checks](reference.json) and [48 measured channels](room.json). Quick checks use only Node. For the full run use Python 3.12 with the pinned packages, npm and a Chromium executable. Use a fresh output directory for the static build.

```sh
node tests/check.mjs
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements-test.txt
npm ci --ignore-scripts
mkdir -p preview
sh tests/static.sh preview/decaybench
PYTHON=.venv/bin/python CHROMIUM=/usr/bin/chromium STATIC_ROOT=preview/decaybench BROWSER_TESTS=1 sh tests/run.sh
```

The test deliberately passes a text file as a WAV, so one refusal is expected. The optional source reconstruction in [the report](REPORT.md#rebuild-the-measured-example) downloads only the original acoustic measurement file. No network is required for the standard tests once test dependencies are installed.

Original software under [MIT](LICENSE). The measured example and derived data use [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Adapted from Jon Francombe, 2017, [IoSR Listening Room Multichannel BRIR dataset](https://doi.org/10.15126/surreydata.00813511), Institute of Sound Recording, University of Surrey, UK. Retain [the attribution and change notice](NOTICE.md) with reused measurements.

## 简体中文

给萨里大学实测的房间脉冲响应加上模拟噪声后，直接积分得到的 T20 从约 0.205 秒升至 7.43 秒。DecayBench 可以检查曲线在哪一段受到噪声影响，比较不同方法，并在证据不足时拒绝采用拟合值。

安装 Node.js 22.12 或更新版本，运行 `node cli.mjs` 即可离线复现实例。运行 `python3 -m http.server 8000 --bind 127.0.0.1`，打开 <http://127.0.0.1:8000/> 后选择「简中」可使用交互界面。

默认案例为萨里大学正中扬声器的左耳响应，额外添加 −40 分贝模拟噪声。校正后 T20 为 0.2034 秒，T30 因余量不足暂不采用。关闭加噪，原始信号的 T20 为 0.2049 秒。真实宽带混响时间未知。

选择「测试 11 档」可在同一噪声序列下切换不同强度。调整保留比例可模拟录音提前结束。点击曲线或用方向键查看采样块，下载 SVG 图、CSV 曲线和 JSON 诊断。支持本地单声道及双声道 WAV，输入须为已反卷积的单次脉冲响应。导入文件默认关闭加噪。文件在浏览器内处理，刷新会清空会话。

这套经验筛查衡量单个位置和声道的宽带衰减。合成噪声可能掩盖原来不稳定的尾段，导致加噪后反而通过。请检查原始信号、拟合范围和残差，不能据此认证房间性能。上方复现命令可运行独立数值校验、对照实验与浏览器测试。代码采用 MIT 许可，实测数据按 CC BY 4.0 署名使用，详见[来源说明](NOTICE.md)和[技术报告](REPORT.md)。
