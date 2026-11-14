# MAX model selection — November 2, 2026

## Hardware and scope

Machine B was inspected directly: GTX 1650 Ti Max-Q, 4096 MiB VRAM, approximately 16 GB RAM. Ollama reports version 0.40.12. Installed-model tests use eight identical tasks: syntax repair, JSON parsing, stable deduplication, ring buffer, execution status, path containment, and two explicit MAX tool-protocol requests. Each model gets one attempt at temperature 0, seed 42, 4096 context and 512 output tokens. These are diagnostic tests, not a comprehensive engineering benchmark.

Installed templates/system prompts are retained. This compares the installed configurations, not weights under a perfectly controlled common prompt. Background MAX/SOMA requests share Ollama, so loading/queue times are not clean isolated speed measurements. Reasoning models may require a larger token budget to reach a final answer; a truncated response is a budget failure, not proof that the model cannot solve the task.

## New Hugging Face candidates

These are researched candidates, not locally benchmarked replacements. No model was downloaded or deleted during this review, and no production routing was changed.

| Candidate | Exact Q4_K_M weight download | Intended experiment |
|---|---:|---|
| Qwen3.5-2B | 1,280,835,840 bytes (1.28 GB / 1.19 GiB) | First speed/quality candidate for the 4 GB worker |
| IBM Granite-4.2-3B | 2,244,011,552 bytes (2.24 GB / 2.09 GiB) | First compact agent/tool-use alternative |
| Qwen3.5-4B | 2,740,937,888 bytes (2.74 GB / 2.55 GiB) | Higher-capacity candidate if runtime headroom and speed are acceptable |

Exact file sizes were obtained from Hugging Face repository metadata. Weight-file size is not total VRAM usage: runtime buffers, context cache, desktop use, other models, and (for vision) projector memory also matter. Start with modest context and verify residency and measured performance rather than assuming any model fits entirely on the GPU.

Qwen3.5 is a February 2026 model family; the official 2B and 4B repositories are Apache-2.0. The quantized builds linked below are published by Unsloth, separately from Qwen's original weights. The model documentation describes explicit thinking/non-thinking handling, so serving-template support must be validated before benchmarking; merely appending an arbitrary think-toggle prompt is insufficient.

- [Official Qwen3.5-2B card](https://huggingface.co/Qwen/Qwen3.5-2B)
- [Official Qwen3.5-4B card](https://huggingface.co/Qwen/Qwen3.5-4B)
- [2B Q4_K_M file](https://huggingface.co/unsloth/Qwen3.5-2B-GGUF/blob/main/Qwen3.5-2B-Q4_K_M.gguf)
- [4B GGUF repository](https://huggingface.co/unsloth/Qwen3.5-4B-GGUF)

IBM's Granite-4.2-3B card lists an August 25, 2026 release, Apache-2.0 license, and coding/tool-use capabilities. It offers thinking, non-thinking, and low-effort modes. IBM publishes its own GGUF repository, which reduces uncertainty about third-party conversion provenance. Its public benchmark claims still need local verification; no superiority over MAX's installed models has been established here.

- [Official Granite-4.2-3B card](https://huggingface.co/ibm-granite/granite-4.2-3b)
- [Official Granite GGUF repository](https://huggingface.co/ibm-granite/granite-4.2-3b-GGUF)
- [Granite Q4_K_M file](https://huggingface.co/ibm-granite/granite-4.2-3b-GGUF/blob/main/granite-4.2-3b-Q4_K_M.gguf)

Additional candidate: [Nanbeige4.2-3B](https://huggingface.co/Nanbeige/Nanbeige4.2-3B) targets agentic tasks under Apache-2.0, but its card's Transformers path uses custom model code. GGUF conversion/runtime compatibility should be confirmed separately before prioritizing it for this Ollama setup.

## Selection policy

Keep the best measured local fallback until a replacement passes the same executable checks and a second set of held-out repository tasks. Compare code correctness and tool protocol separately. Require acceptable warm response time and memory headroom. Give thinking models an explicit, separately reported reasoning budget. Do not promote a model solely because it is newer, larger, or has an impressive model card.

The launcher currently assigns max-coder:v3 to every tier, including FAST. Routing should ultimately use a measured fast model for lightweight jobs and a more capable verified model for difficult work. This review does not change that routing.

## Cleanup considerations

Five installed names share the exact same Qwen coder weight blob: max-coder:v2, max-coder:latest, soma-aurora:latest, soma-logos:latest, and qwen2.5-coder:1.5b. gemma3:4b and max-gemma:v2 also share a weight blob. Removing one alias generally does not reclaim the shared weights while another alias still references them. Their system prompts and settings may differ even though the weights match. MAX's overnight researcher directly references soma-logos:latest, so removing it without updating callers could break that workflow.

## Local results

| Installed configuration | Passes | Coding | Tool protocol | Observed generation tok/s |
|---|---:|---:|---:|---:|
| gemma3:4b | 5/8 | 3/6 | 2/2 | 8.2 |
| max-coder:v3 | 4/8 | 2/6 | 2/2 | 4.6 |
| qwen2.5-coder:1.5b | 3/8 | 2/6 | 1/2 | 82.7 |
| max-coder:v2 | 3/8 | 2/6 | 1/2 | 77.1 |
| max-gemma:v2 | 3/8 | 2/6 | 1/2 | 7.0 |
| qwen2.5:1.5b | 2/8 | 2/6 | 0/2 | 80.0 |
| deepseek-r1:1.5b | 1/8 | 1/6 | 0/2 | 80.3 |

DeepSeek-R1 had six truncated responses at 512 tokens. Retrying those six tasks at 2048 tokens rescued none (0/6); four still reached the larger cap. Its equal-budget result remains 1/8. The general Qwen model also had one truncated response; it was not given a larger-budget retry.

Stock Gemma is the best observed quality configuration on this small set; the 1.5B coders are substantially faster. Neither result establishes dependable autonomous engineering. All tested configurations failed the ring-buffer, execution-status, and path-boundary tasks. These include cases with syntactically valid but functionally wrong code.

The customized max-gemma configuration scored 3/8 while stock gemma3 scored 5/8 using the same weight blob. This motivates reviewing prompts/settings, not claiming the weights changed. The untested SOMA aliases may also differ in configuration despite sharing weights.

Proposed next experiment: benchmark Granite-4.2-3B Q4_K_M for a compact coding/tool-use alternative, and Qwen3.5-2B Q4_K_M for the speed tier. These are size- and capability-based candidate choices, not claims of measured superiority. Test Qwen3.5-4B after checking GPU headroom.

Full task outcomes and separate retry results: logs/model-selection-2026-11-02/comparison.md. Raw outputs, settings, metadata, and timing receipts remain in the linked JSON reports.
