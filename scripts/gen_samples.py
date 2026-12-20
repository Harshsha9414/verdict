#!/usr/bin/env python3
"""Generate synthetic sample files for every supported MIME type plus 5 PDFs.

Usage: python3 scripts/gen_samples.py <out_dir>

Writes <out_dir>/manifest.json and media under <out_dir>/. Files are tiny
synthetic artifacts for measurement only; nothing here is real client data.
Requires ImageMagick (magick) and ffmpeg on PATH.
"""
import json
import os
import shutil
import subprocess
import sys


def run(cmd):
    proc = subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    if proc.returncode != 0:
        raise RuntimeError(f"{cmd[0]} failed: {proc.stderr.decode(errors='replace')[:200]}")


def esc(s):
    return s.replace("\\", r"\\").replace("(", r"\(").replace(")", r"\)")


def make_pdf(path, pages_lines):
    n = len(pages_lines)
    objs = {}
    kids = []
    next_id = 3
    page_ids = []
    for _ in pages_lines:
        page_ids.append(next_id)
        kids.append(f"{next_id} 0 R")
        next_id += 2
    objs[1] = b"<< /Type /Catalog /Pages 2 0 R >>"
    objs[2] = f"<< /Type /Pages /Kids [{' '.join(kids)}] /Count {n} >>".encode()
    objs[3] = b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"
    for idx, lines in enumerate(pages_lines):
        pid, cid = page_ids[idx], page_ids[idx] + 1
        ops = ["BT", "/F1 10 Tf", "50 760 Td"]
        for i, line in enumerate(lines):
            if i:
                ops.append("0 -14 Td")
            ops.append(f"({esc(line)}) Tj")
        ops.append("ET")
        stream = "\n".join(ops).encode("latin-1")
        objs[pid] = (
            f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
            f"/Resources << /Font << /F1 3 0 R >> >> /Contents {cid} 0 R >>"
        ).encode()
        objs[cid] = (
            b"<< /Length " + str(len(stream)).encode() + b" >>\nstream\n" + stream + b"\nendstream"
        )
    max_id = max(objs)
    out = bytearray(b"%PDF-1.4\n")
    offsets = {}
    for i in range(1, max_id + 1):
        offsets[i] = len(out)
        out += f"{i} 0 obj\n".encode() + objs[i] + b"\nendobj\n"
    xref = len(out)
    out += f"xref\n0 {max_id + 1}\n0000000000 65535 f \n".encode()
    for i in range(1, max_id + 1):
        out += f"{offsets[i]:010d} 00000 n \n".encode()
    out += f"trailer\n<< /Size {max_id + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
    with open(path, "wb") as handle:
        handle.write(out)


def main():
    outdir = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else "/tmp/verdict-samples")
    os.makedirs(outdir, exist_ok=True)
    manifest = []

    def add(family, mime, filename, path, label, note=""):
        manifest.append(
            {
                "id": f"{mime}|{filename}",
                "family": family,
                "mime": mime,
                "filename": filename,
                "path": os.path.abspath(path),
                "label": label,
                "note": note,
            }
        )

    # --- 5 PDFs -----------------------------------------------------------
    pdf_dir = os.path.join(outdir, "pdf")
    os.makedirs(pdf_dir, exist_ok=True)
    sentence = "The tenant must give sixty days written notice before ending this agreement. "
    pdfs = [
        ("pdf_tiny.pdf", "tiny", 1, [["Hello."]]),
        (
            "pdf_2page_lease.pdf",
            "small",
            2,
            [
                ["RESIDENTIAL RENTAL AGREEMENT"]
                + [sentence.strip() for _ in range(8)],
                ["LATE PAYMENT AND SUBLETTING"] + [sentence.strip() for _ in range(8)],
            ],
        ),
        (
            "pdf_5page_medium.pdf",
            "medium",
            5,
            [[f"Clause {p + 1}. {sentence.strip()}" for _ in range(12)] for p in range(5)],
        ),
        (
            "pdf_1page_dense.pdf",
            "medium",
            1,
            [["Residential Rental Agreement"] + [(sentence * 4).strip() for _ in range(35)]],
        ),
        (
            "pdf_25page_text.pdf",
            "large",
            25,
            [[f"Page {p + 1}."] + [sentence.strip() for _ in range(12)] for p in range(25)],
        ),
    ]
    for filename, label, pages, content in pdfs:
        path = os.path.join(pdf_dir, filename)
        make_pdf(path, content)
        add("pdf", "application/pdf", filename, path, label, f"{pages} page(s)")

    # --- Images: 8 types x 5 sizes ----------------------------------------
    img_dir = os.path.join(outdir, "images")
    os.makedirs(img_dir, exist_ok=True)
    sizes = [
        ("small_256", 256, 256),
        ("small_512", 512, 512),
        ("medium_1024", 1024, 1024),
        ("wide_1600x900", 1600, 900),
        ("large_3000x2000", 3000, 2000),
    ]
    images = [
        ("image/png", "png", "png"),
        ("image/jpeg", "jpg", "jpg"),
        ("image/webp", "webp", "webp"),
        ("image/heic", "heic", "heic"),
        ("image/heif", "heif", "heif"),
        ("image/gif", "gif", "gif"),
        ("image/bmp", "bmp", "bmp"),
        ("image/tiff", "tif", "tiff"),
    ]
    for mime, ext, coder in images:
        for label, w, h in sizes:
            filename = f"{label}.{ext}"
            path = os.path.join(img_dir, mime.replace("/", "_") + "_" + filename)
            src = "gradient:skyblue-navy" if w <= 512 else "plasma:fractal"
            try:
                if mime in ("image/heic", "image/heif"):
                    # ImageMagick's HEIC writer produced files Google rejected; macOS sips
                    # writes valid HEIC/HEIF containers (HEIF reuses the HEIC bitstream).
                    tmp_jpg = os.path.join(img_dir, f".tmp_{w}x{h}.jpg")
                    tmp_heic = os.path.join(img_dir, f".tmp_{w}x{h}.heic")
                    run(["magick", "-size", f"{w}x{h}", src, f"jpg:{tmp_jpg}"])
                    try:
                        run(["sips", "-s", "format", "heic", tmp_jpg, "--out", tmp_heic])
                        shutil.copyfile(tmp_heic, path)
                    finally:
                        for tmp in (tmp_jpg, tmp_heic):
                            if os.path.exists(tmp):
                                os.remove(tmp)
                else:
                    run(["magick", "-size", f"{w}x{h}", src, f"{coder}:{path}"])
            except Exception as exc:  # pragma: no cover - environment dependent
                print(f"skip image {mime} {label}: {exc}")
                continue
            add("image", mime, filename, path, label.split("_")[0], f"{w}x{h}")

    # --- Audio: 13 types x 5 durations ------------------------------------
    audio_dir = os.path.join(outdir, "audio")
    os.makedirs(audio_dir, exist_ok=True)
    durations = [0.6, 1.2, 2.5, 4.0, 6.0]
    freqs = [330, 440, 550, 660, 770]
    audios = [
        ("audio/wav", "wav", ["-c:a", "pcm_s16le"]),
        ("audio/mp3", "mp3", ["-c:a", "libmp3lame", "-b:a", "64k"]),
        ("audio/mpeg", "mp3", ["-c:a", "libmp3lame", "-b:a", "64k"]),
        ("audio/aiff", "aiff", ["-c:a", "pcm_s16be"]),
        ("audio/aac", "aac", ["-c:a", "aac", "-f", "adts"]),
        ("audio/ogg", "ogg", ["-ac", "2", "-c:a", "vorbis", "-strict", "-2", "-f", "ogg"]),
        ("audio/flac", "flac", ["-c:a", "flac"]),
        ("audio/m4a", "m4a", ["-c:a", "aac", "-f", "ipod"]),
        ("audio/opus", "opus", ["-c:a", "libopus", "-f", "ogg"]),
        ("audio/webm", "webm", ["-c:a", "libopus"]),
        # Raw G.711/L16 needed 8 kHz mono and (for alaw/mulaw) WAV framing to be
        # decodable; the proxy adds RFC 2586 rate/channels params for audio/l16.
        ("audio/l16", "l16", ["-ar", "8000", "-ac", "1", "-c:a", "pcm_s16le", "-f", "s16le"]),
        ("audio/alaw", "alaw", ["-ar", "8000", "-ac", "1", "-c:a", "pcm_alaw", "-f", "wav"]),
        ("audio/mulaw", "mulaw", ["-ar", "8000", "-ac", "1", "-c:a", "pcm_mulaw", "-f", "wav"]),
    ]
    for mime, ext, codec in audios:
        for i, (duration, freq) in enumerate(zip(durations, freqs)):
            filename = f"{duration:.1f}s.{ext}"
            path = os.path.join(audio_dir, mime.replace("/", "_") + f"_{i}.{ext}")
            try:
                run(
                    ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
                     "-f", "lavfi", "-i", f"sine=frequency={freq}:duration={duration}"]
                    + codec
                    + [path]
                )
            except Exception as exc:  # pragma: no cover
                print(f"skip audio {mime} {duration}s: {exc}")
                continue
            add("audio", mime, filename, path, f"{duration:.1f}s", f"{duration:.2f} seconds")

    # --- Video: 8 types x 5 durations -------------------------------------
    video_dir = os.path.join(outdir, "video")
    os.makedirs(video_dir, exist_ok=True)
    vdurations = [0.5, 1.0, 1.5, 2.0, 3.0]
    videos = [
        ("video/mp4", "mp4", ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "ultrafast", "-f", "mp4"]),
        ("video/mpeg", "mpeg", ["-c:v", "mpeg2video", "-q:v", "5", "-f", "mpeg"]),
        ("video/mov", "mov", ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "ultrafast", "-f", "mov"]),
        ("video/avi", "avi", ["-c:v", "mpeg4", "-q:v", "5", "-f", "avi"]),
        ("video/webm", "webm", ["-c:v", "libvpx", "-b:v", "200k", "-f", "webm"]),
        ("video/wmv", "wmv", ["-c:v", "wmv2"]),
        ("video/x-flv", "flv", ["-c:v", "flv", "-f", "flv"]),
        ("video/3gpp", "3gp", ["-c:v", "h263", "-s", "352x288", "-f", "3gp"]),
    ]
    for mime, ext, codec in videos:
        for i, duration in enumerate(vdurations):
            filename = f"{duration:.1f}s.{ext}"
            path = os.path.join(video_dir, mime.replace("/", "_") + f"_{i}.{ext}")
            size = "352x288" if ext == "3gp" else "640x480"
            try:
                run(
                    ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
                     "-f", "lavfi", "-i", f"testsrc=size={size}:rate=10:duration={duration}"]
                    + codec
                    + [path]
                )
            except Exception as exc:  # pragma: no cover
                print(f"skip video {mime} {duration}s: {exc}")
                continue
            add("video", mime, filename, path, f"{duration:.1f}s", f"{duration:.2f} seconds, {size}")

    manifest_path = os.path.join(outdir, "manifest.json")
    with open(manifest_path, "w") as handle:
        json.dump(manifest, handle, indent=2)
    counts = {}
    for item in manifest:
        counts[item["family"]] = counts.get(item["family"], 0) + 1
    mimes = len({item["mime"] for item in manifest})
    print(f"wrote {len(manifest)} sample entries covering {mimes} MIME types: {counts}")
    print(manifest_path)


if __name__ == "__main__":
    main()
