# homecoder

A coding assistant that runs on your own Windows PC. After setup it needs no internet, no account and no API key, and your code stays on the machine.

## Set it up

1. Download this folder and double-click `setup.cmd`.
2. Say yes to the download. Setup checks your graphics card and memory, then picks the model that fits.
3. Open a new PowerShell window and chat with it: `ollama run homecoder`

On a PC without a large graphics card, `ollama run homecoder --think=false` answers sooner, because the model skips its thinking step. Close big apps first: it runs slowly when memory is nearly full.

To see what it would do without changing anything, run `.\setup.cmd -Plan`.

| Your PC | Model | Download |
| --- | --- | --- |
| 24 GB graphics card | `qwen3.8:27b` | 19 GB |
| 8 to 16 GB graphics card | `qwen3.5:9b` | 7.6 GB |
| 32 GB memory, smaller card | `qwen3-coder:30b` | 19 GB |
| 16 GB memory, smaller card | `qwen3.5:4b` | 4 GB |
| 8 GB memory | `qwen3.5:2b` | 3.1 GB |

These picks come from download sizes and published guides, not from a benchmark of our own. Any other [Ollama model](https://ollama.com/library) works too: `.\setup.cmd -Model <name>`.

## Make it yours

Edit `instructions.txt`, which says how homecoder should behave, and run `setup.cmd` again. The model is not downloaded twice.

`-Context 32768` lets it see more code at once and uses more memory. `-Name` gives it another name.

## Use it in other apps

Any app that supports Ollama can use it at `http://localhost:11434` with the model name `homecoder`. In [tandemdesk](https://github.com/velutinous/tandemdesk), add Ollama as the provider.

## What it is

homecoder is an open model made by Alibaba's Qwen team, with its own name, instructions and settings. It was not trained from zero. To read the model's license, run `ollama show homecoder --license`. Small models make more mistakes than large cloud ones, so check the code they write.

## Remove it

`ollama rm homecoder`, then `ollama rm` with the model from the table. Uninstall Ollama from Windows Settings.

Needs Windows 10 22H2 or newer. Tests: `powershell -File test\setup.test.ps1`. The [Windows workflow](../.github/workflows/homecoder.yml) also runs the whole setup on a clean machine.
