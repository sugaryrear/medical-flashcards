import io
import json
import shutil
import sys
from pathlib import Path

from PIL import Image, features


manifest_path = Path(sys.argv[1]).resolve()
output_root = Path(sys.argv[2]).resolve()
entries = json.loads(manifest_path.read_text(encoding="utf-8"))
if not features.check("webp"):
    raise RuntimeError("Pillow was built without WebP support.")

name_map = {}
for entry in entries:
    source = Path(entry["source"]).resolve()
    target_dir = (output_root / entry["key"]).resolve()
    if not source.is_file():
        raise FileNotFoundError(f"Referenced study figure is missing: {source}")
    target_dir.mkdir(parents=True, exist_ok=True)

    image_name = entry["name"]
    target_name = image_name
    if source.suffix.lower() == ".png":
        with Image.open(source) as image:
            has_alpha = "A" in image.getbands() or "transparency" in image.info
            converted = image.convert("RGBA" if has_alpha else "RGB")
            output = io.BytesIO()
            options = {"lossless": True, "method": 6}
            if image.info.get("icc_profile"):
                options["icc_profile"] = image.info["icc_profile"]
            converted.save(output, format="WEBP", **options)
            if output.tell() < source.stat().st_size:
                target_name = f"{source.stem}.lossless.webp"
                (target_dir / target_name).write_bytes(output.getvalue())

    if target_name == image_name:
        shutil.copyfile(source, target_dir / target_name)
    name_map[f"{entry['key']}/{image_name}"] = target_name

print(json.dumps(name_map, separators=(",", ":")))
