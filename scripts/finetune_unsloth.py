#!/usr/bin/env python3
"""
=============================================================================
MAX Fine-Tuning Engine — Unsloth QLoRA / DPO Training Pipeline
=============================================================================
Fine-tunes a Qwen2.5-Coder base model on MAX's collected self-model memories,
agentic problem-solving steps, and DPO preference pairs.
Directly exports 4-bit quantized GGUF weights for Ollama / llama.cpp execution.

Usage:
  python scripts/finetune_unsloth.py --model 1.5B --format dpo
  python scripts/finetune_unsloth.py --model 7B --format sharegpt --export_gguf
=============================================================================
"""

import os
import sys
import json
import argparse
from pathlib import Path

if hasattr(sys.stdout, "reconfigure"):
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

def parse_args():
    parser = argparse.ArgumentParser(description="Fine-tune MAX with Unsloth QLoRA")
    parser.add_argument("--profile", type=str, default="auto", choices=["auto", "machine_a", "machine_b", "custom"],
                        help="Hardware profile (machine_a: RTX 5070 12GB / machine_b: GTX 1650 Ti 4GB)")
    parser.add_argument("--model", type=str, default="7B", choices=["1.5B", "3B", "7B", "14B"],
                        help="Qwen2.5-Coder model size (7B for Machine A RTX 5070 / 1.5B for local 4GB)")
    parser.add_argument("--format", type=str, default="dpo", choices=["dpo", "sharegpt", "alpaca"],
                        help="Training data format to use from .max/dataset/")
    parser.add_argument("--max_seq_length", type=int, default=4096,
                        help="Maximum sequence token length")
    parser.add_argument("--dataset_path", type=str, default=None,
                        help="Explicit path to JSON dataset file (overrides --format search)")
    parser.add_argument("--epochs", type=int, default=3,
                        help="Number of training epochs")
    parser.add_argument("--batch_size", type=int, default=2,
                        help="Per-device training batch size")
    parser.add_argument("--learning_rate", type=float, default=2e-4,
                        help="Learning rate for AdamW")
    parser.add_argument("--export_gguf", action="store_true", default=True,
                        help="Automatically export 4-bit GGUF (q4_k_m) on completion")
    parser.add_argument("--output_dir", type=str, default="dist/max_model_gguf",
                        help="Output directory for merged weights / GGUF")
    parser.add_argument("--inspect", "--dry-run", action="store_true", dest="inspect",
                        help="Validate dataset formatting, calculate token stats and VRAM fit without training")
    args = parser.parse_args()

    # Apply hardware profile defaults if set
    if args.profile == "machine_a":
        args.model = "7B"
        args.batch_size = 2
        args.max_seq_length = 4096
    elif args.profile == "machine_b":
        args.model = "1.5B"
        args.batch_size = 1
        args.max_seq_length = 2048

    return args

def inspect_dataset(dataset_file, format_name, model_size, max_seq_length):
    print("\n🔍 --- DATASET & HARDWARE INSPECTION REPORT ---")
    with open(dataset_file, "r", encoding="utf-8") as f:
        data = json.load(f)

    count = len(data)
    print(f"  Total Records: {count}")
    print(f"  Format:        {format_name}")
    print(f"  File:          {dataset_file}")

    lengths = []
    if format_name == "dpo":
        for item in data[:500]:
            p_len = len(item.get("prompt", "")) // 4
            c_len = len(item.get("chosen", "")) // 4
            lengths.append(p_len + c_len)
    elif format_name == "sharegpt":
        for item in data[:500]:
            total_chars = sum(len(c.get("value", "")) for c in item.get("conversations", []))
            lengths.append(total_chars // 4)
    else: # alpaca
        for item in data[:500]:
            i_len = len(item.get("instruction", "")) // 4
            inp_len = len(item.get("input", "")) // 4
            o_len = len(item.get("output", "")) // 4
            lengths.append(i_len + inp_len + o_len)

    if lengths:
        avg_tokens = sum(lengths) // len(lengths)
        max_tokens = max(lengths)
        over_budget = sum(1 for l in lengths if l > max_seq_length)
        print(f"  Est Avg Tokens: {avg_tokens}")
        print(f"  Est Max Tokens: {max_tokens} (sample of 500)")
        print(f"  Clipping Rate:  {over_budget}/{len(lengths)} ({over_budget*100/len(lengths):.1f}%) > {max_seq_length} tokens")

    # Hardware VRAM Estimations
    vram_estimates = {
        "1.5B": {"base_4bit": 1.2, "lora_ctx": 1.8, "recommended_gpu": "GTX 1650 Ti / RTX 3050 (4-6GB)"},
        "3B":   {"base_4bit": 2.2, "lora_ctx": 2.5, "recommended_gpu": "RTX 3060 / RTX 4060 (6-8GB)"},
        "7B":   {"base_4bit": 5.2, "lora_ctx": 3.8, "recommended_gpu": "Machine A RTX 5070 (12GB)"},
        "14B":  {"base_4bit": 9.5, "lora_ctx": 5.5, "recommended_gpu": "RTX 3090 / RTX 4090 (24GB)"}
    }
    est = vram_estimates.get(model_size, {"base_4bit": 5.0, "lora_ctx": 4.0, "recommended_gpu": "12GB+"})
    total_est_vram = est["base_4bit"] + est["lora_ctx"]
    print("\n🖥️  --- HARDWARE & VRAM COMPATIBILITY ---")
    print(f"  Target Architecture: Qwen2.5-Coder-{model_size}-Instruct")
    print(f"  4-bit Base Model:    ~{est['base_4bit']:.1f} GB")
    print(f"  LoRA + Context:      ~{est['lora_ctx']:.1f} GB (max_seq={max_seq_length})")
    print(f"  Total VRAM Required: ~{total_est_vram:.1f} GB")
    print(f"  Target Hardware:     {est['recommended_gpu']}")

    if model_size == "7B" and total_est_vram <= 12.0:
        print("  ✅ FIT CONFIRMED: Fits comfortably inside Machine A RTX 5070 (12 GB VRAM) with ~3 GB headroom.")
    elif model_size == "1.5B" and total_est_vram <= 4.0:
        print("  ✅ FIT CONFIRMED: Fits inside Machine B GTX 1650 Ti (4 GB VRAM).")
    print("------------------------------------------\n")
    return True

def main():
    args = parse_args()
    print("=" * 60)
    print("         MAX UNSLOTH QLoRA / DPO TRAINING ENGINE (v3.0)     ")
    print(f"  Model: Qwen2.5-Coder-{args.model}-Instruct")
    print(f"  Format: {args.format}")
    print(f"  Profile: {args.profile}")
    print(f"  Max Context: {args.max_seq_length} tokens")
    print("=" * 60)

    if args.dataset_path:
        dataset_file = Path(args.dataset_path)
    else:
        dataset_dir = Path(os.getcwd()) / ".max" / "dataset"
        candidates = [
            f"sovereign_v4_coding_{args.format}.json",
            f"sovereign_v3_{args.format}.json",
            f"sovereign_v2_{args.format}.json",
            f"master_{args.format}.json",
            f"compiled_{args.format}.json",
            f"trajectories_{args.format}.json"
        ]
        dataset_file = None
        for cand in candidates:
            cand_path = dataset_dir / cand
            if cand_path.exists():
                dataset_file = cand_path
                break

    if not dataset_file or not dataset_file.exists():
        print(f"❌ Error: Dataset file not found for format '{args.format}'.")
        print("Run `node tools/compile_sovereign_dataset.mjs` first to generate dataset files.")
        sys.exit(1)

    print(f"✅ Found dataset: {dataset_file} ({dataset_file.stat().st_size / 1024:.1f} KB)")

    if args.inspect:
        inspect_dataset(dataset_file, args.format, args.model, args.max_seq_length)
        print("🔍 Inspection complete. To start training, run without --inspect.")
        sys.exit(0)

    try:
        from unsloth import FastLanguageModel
        from unsloth import is_bfloat16_supported
        import torch
        from datasets import load_dataset
        from trl import SFTTrainer, DPOTrainer
        from transformers import TrainingArguments
    except ImportError:
        print("\n⚠️  Unsloth dependencies not installed in current Python environment.")
        print("To run training on a GPU instance (Colab, RunPod, or local Linux GPU):")
        print("  pip install \"unsloth[colab-new] @ git+https://github.com/unslothai/unsloth.git\"")
        print("  pip install --no-deps trl peft loralib sentencepiece bitsandbytes transformers datasets")
        print(f"\nConfiguration verified: Ready for execution with {dataset_file}.")
        return

    model_name = f"unsloth/Qwen2.5-Coder-{args.model}-Instruct-bnb-4bit"
    print(f"⬇️  Loading 4-bit base model: {model_name}...")

    model, tokenizer = FastLanguageModel.from_pretrained(
        model_name=model_name,
        max_seq_length=args.max_seq_length,
        dtype=None, # Auto detect Float16 / Bfloat16
        load_in_4bit=True,
    )

    print("🔧 Applying LoRA target adapters (r=16, alpha=16)...")
    model = FastLanguageModel.get_peft_model(
        model,
        r=16,
        target_modules=["q_proj", "k_proj", "v_proj", "o_proj",
                        "gate_proj", "up_proj", "down_proj"],
        lora_alpha=16,
        lora_dropout=0, # Unsloth optimized: 0 dropout
        bias="none",
        use_gradient_checkpointing="unsloth",
        random_state=3407,
        max_seq_length=args.max_seq_length,
    )

    print(f"📖 Loading and formatting dataset ({args.format})...")
    with open(dataset_file, "r", encoding="utf-8") as f:
        raw_data = json.load(f)
    print(f"Loaded {len(raw_data)} training samples.")

    training_args = TrainingArguments(
        output_dir="runs/max_checkpoint",
        per_device_train_batch_size=args.batch_size,
        gradient_accumulation_steps=4,
        warmup_steps=10,
        num_train_epochs=args.epochs,
        learning_rate=args.learning_rate,
        fp16=not is_bfloat16_supported(),
        bf16=is_bfloat16_supported(),
        logging_steps=5,
        optim="adamw_8bit",
        weight_decay=0.01,
        lr_scheduler_type="cosine",
        seed=3407,
    )

    if args.format == "dpo":
        print("🚀 Starting Direct Preference Optimization (DPO)...")
        from datasets import Dataset
        from trl import DPOConfig
        dpo_args = DPOConfig(
            output_dir="runs/max_checkpoint",
            per_device_train_batch_size=args.batch_size,
            gradient_accumulation_steps=4,
            warmup_steps=10,
            num_train_epochs=args.epochs,
            learning_rate=args.learning_rate,
            fp16=not is_bfloat16_supported(),
            bf16=is_bfloat16_supported(),
            logging_steps=5,
            optim="adamw_8bit",
            weight_decay=0.01,
            lr_scheduler_type="cosine",
            seed=3407,
            beta=0.1,
            max_length=args.max_seq_length,
            max_prompt_length=args.max_seq_length // 2,
        )
        dpo_dataset = Dataset.from_list(raw_data)
        trainer = DPOTrainer(
            model=model,
            ref_model=None,
            args=dpo_args,
            train_dataset=dpo_dataset,
            tokenizer=tokenizer,
        )
    else:
        print("🚀 Starting Supervised Fine-Tuning (SFT)...")
        from datasets import Dataset
        sft_dataset = Dataset.from_list(raw_data)
        trainer = SFTTrainer(
            model=model,
            tokenizer=tokenizer,
            train_dataset=sft_dataset,
            dataset_text_field="text" if "text" in raw_data[0] else "instruction",
            max_seq_length=args.max_seq_length,
            dataset_num_proc=2,
            packing=False,
            args=training_args,
        )

    trainer.train()
    print("🎉 Training completed successfully!")

    if args.export_gguf:
        print(f"📦 Exporting 4-bit quantized GGUF (q4_k_m) to {args.output_dir}...")
        model.save_pretrained_gguf(
            args.output_dir,
            tokenizer,
            quantization_method="q4_k_m"
        )
        modelfile_path = Path(args.output_dir) / "Modelfile"
        with open(modelfile_path, "w", encoding="utf-8") as f:
            f.write("""FROM ./unsloth.Q4_K_M.gguf

PARAMETER stop "<|im_start|>"
PARAMETER stop "<|im_end|>"
PARAMETER stop "<|endoftext|>"
PARAMETER temperature 0.2
PARAMETER top_p 0.9
PARAMETER num_ctx 8192

SYSTEM \"\"\"You are MAX (Maxwell), a sovereign AI systems, software, and robotics engineering partner built by Barry (Undeca). You operate with deep technical competence, sharp dry wit, and strict physical disk verification. You call tools concisely and never emit conversational roleplay without tool receipts.\"\"\"
""")
        print(f"✅ GGUF and Ollama Modelfile created in {args.output_dir}")
        print("To load into Ollama: ollama create max-coder:v3 -f dist/max_model_gguf/Modelfile")

if __name__ == "__main__":
    main()
