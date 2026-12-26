#!/usr/bin/env python3
"""Convert a Hugging Face Whisper model into the files the app downloads.

  pip install torch transformers openai-whisper onnx onnxruntime
  git clone https://github.com/k2-fsa/sherpa-onnx && git -C sherpa-onnx checkout v2.0.3

  python build_voice_model.py en openai/whisper-base.en base.en --sherpa sherpa-onnx
  python build_voice_model.py si heymeowcat/whisper-small-sinhala small --sherpa sherpa-onnx
  python build_voice_model.py ta vasista22/whisper-tamil-small small --sherpa sherpa-onnx

Upload everything in voice-models/ to one HTTPS folder and build the app with
--dart-define=VOICE_MODEL_BASE_URL=https://.../voice-models
"""
import argparse
import contextlib
import functools
import hashlib
import importlib.util
import json
import os
import shutil
import sys
import tempfile
from pathlib import Path

import torch
import whisper
from transformers import WhisperForConditionalGeneration
from whisper.model import ModelDimensions, Whisper, disable_sdpa

# Order matters: longer names first.
RENAMES = [
    ("encoder.layer_norm.", "encoder.ln_post."),
    ("decoder.layer_norm.", "decoder.ln."),
    (".layers.", ".blocks."),
    (".self_attn_layer_norm.", ".attn_ln."),
    (".encoder_attn_layer_norm.", ".cross_attn_ln."),
    (".final_layer_norm.", ".mlp_ln."),
    (".self_attn.", ".attn."),
    (".encoder_attn.", ".cross_attn."),
    (".q_proj.", ".query."),
    (".k_proj.", ".key."),
    (".v_proj.", ".value."),
    (".out_proj.", ".out."),
    (".fc1.", ".mlp.0."),
    (".fc2.", ".mlp.2."),
    ("decoder.embed_tokens.", "decoder.token_embedding."),
    ("decoder.embed_positions.weight", "decoder.positional_embedding"),
    ("encoder.embed_positions.weight", "encoder.positional_embedding"),
]


def to_openai(hf) -> Whisper:
    c = hf.config
    model = Whisper(
        ModelDimensions(
            n_mels=c.num_mel_bins,
            n_audio_ctx=c.max_source_positions,
            n_audio_state=c.d_model,
            n_audio_head=c.encoder_attention_heads,
            n_audio_layer=c.encoder_layers,
            n_vocab=c.vocab_size,
            n_text_ctx=c.max_target_positions,
            n_text_state=c.d_model,
            n_text_head=c.decoder_attention_heads,
            n_text_layer=c.decoder_layers,
        )
    )
    state = {}
    for name, value in hf.model.state_dict().items():
        for old, new in RENAMES:
            name = name.replace(old, new)
        state[name] = value
    result = model.load_state_dict(state, strict=False)
    if result.missing_keys or result.unexpected_keys:
        sys.exit(f"Conversion mismatch: {result}")
    return model.float().eval()


def main():
    p = argparse.ArgumentParser()
    p.add_argument("language", choices=["en", "si", "ta"])
    p.add_argument("model", help="Hugging Face id or local folder")
    p.add_argument("size", choices=["tiny", "base", "base.en", "small", "small.en"])
    p.add_argument("--sherpa", required=True, type=Path)
    p.add_argument("--out", default="voice-models", type=Path)
    args = p.parse_args()

    model = to_openai(WhisperForConditionalGeneration.from_pretrained(args.model))

    script = args.sherpa.resolve() / "scripts/whisper/export-onnx.py"
    spec = importlib.util.spec_from_file_location("export_onnx", script)
    export = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(export)
    export.load_model = lambda _: model
    # sherpa-onnx's script is written for the TorchScript exporter, which is no
    # longer the default in recent PyTorch releases.
    torch.onnx.export = functools.partial(torch.onnx.export, dynamo=False)

    out = args.out.resolve()
    out.mkdir(parents=True, exist_ok=True)
    files = {}
    with tempfile.TemporaryDirectory() as work, contextlib.chdir(work):
        sys.argv = ["export", "--model", args.size]
        with disable_sdpa(), torch.no_grad():
            export.main()
        for source, part in [
            (f"{args.size}-encoder.int8.onnx", "encoder.onnx"),
            (f"{args.size}-decoder.int8.onnx", "decoder.onnx"),
            (f"{args.size}-tokens.txt", "tokens.txt"),
        ]:
            target = out / f"{args.language}-{part}"
            shutil.copyfile(source, target)
            with target.open("rb") as f:
                digest = hashlib.file_digest(f, "sha256").hexdigest()
            files[part] = {"sha256": digest, "bytes": os.path.getsize(target)}

    manifest = out / "manifest.json"
    data = json.loads(manifest.read_text()) if manifest.exists() else {}
    data[args.language] = {"source": args.model, "files": files}
    manifest.write_text(json.dumps(data, indent=2))
    total = sum(f["bytes"] for f in files.values()) / 1e6
    print(f"{args.language}: {total:.0f} MB -> {out}")


if __name__ == "__main__":
    main()
