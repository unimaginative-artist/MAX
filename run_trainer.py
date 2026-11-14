
import sys
import os
import subprocess

if hasattr(sys.stdout, "reconfigure"):
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

os.environ["PYTHONUTF8"] = "1"
os.environ["PYTHONIOENCODING"] = "utf-8"

log_file = open("training_run.log", "w", encoding="utf-8", errors="replace")

cmd = [
    r"C:\Users\barry\Desktop\SOMA\.soma_venv\Scripts\python.exe",
    "-u",
    "scripts/finetune_unsloth.py",
    "--model", "1.5B",
    "--export_gguf",
    "--batch_size", "1",
    "--max_seq_length", "2048"
]

print("Launching training subprocess with UTF-8 encoding...")
proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8", errors="replace", env=os.environ)

for line in proc.stdout:
    sys.stdout.write(line)
    sys.stdout.flush()
    log_file.write(line)
    log_file.flush()

proc.wait()
log_file.write(f"\nProcess finished with exit code {proc.returncode}\n")
log_file.close()
print(f"Finished. Exit code: {proc.returncode}")
