"""Package the reviewed extension files, or check the downloadable archive. Python 3.10+."""
import argparse
import hashlib
import io
from pathlib import Path
import sys
from tempfile import NamedTemporaryFile
from zipfile import ZIP_STORED, ZipFile, ZipInfo


ROOT = Path(__file__).resolve().parents[1]
EXTENSION = ROOT / "browser-capture"
ARCHIVE = ROOT / "downloads" / "xhs-radar-browser.zip"
FILES = ("manifest.json", "popup.html", "popup.css", "popup.js", "capture-page.js", "csv.js")


def package():
    buffer = io.BytesIO()
    with ZipFile(buffer, "w", compression=ZIP_STORED) as archive:
        for name in FILES:
            text = (EXTENSION / name).read_text(encoding="utf-8")
            entry = ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, text.encode("utf-8"))
    return buffer.getvalue()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="compare the archive to the reviewed source files")
    parser.add_argument("--out", type=Path, default=ARCHIVE)
    args = parser.parse_args()
    data = package()
    if args.check:
        if not args.out.is_file() or args.out.read_bytes() != data:
            parser.exit(1, "Archive is missing or does not match the source files.\n")
    else:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        pending = None
        try:
            with NamedTemporaryFile(dir=args.out.parent, delete=False) as stream:
                pending = Path(stream.name)
                stream.write(data)
            pending.replace(args.out)
        finally:
            if pending is not None:
                pending.unlink(missing_ok=True)
    print(f"SHA256 {hashlib.sha256(data).hexdigest()}  {args.out.name}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
