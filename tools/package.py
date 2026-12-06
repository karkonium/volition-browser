"""Make a store-upload ZIP with the extension files at the archive root."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(__file__).resolve().parent.parent
extension = root / 'extension'
with ZipFile(root / 'finite-scroll-extension.zip', 'w', ZIP_DEFLATED) as archive:
    for file in sorted(extension.rglob('*')):
        relative = file.relative_to(extension)
        if file.is_file() and not any(part.startswith('.') for part in relative.parts):
            archive.write(file, relative)
print(root / 'finite-scroll-extension.zip')
