# SPDX-License-Identifier: AGPL-3.0-only
"""Check licenses against the actual built font assets, not just JS modules."""
import hashlib
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]


def require(condition, message):
    if not condition:
        raise ValueError(message)


def check(distribution):
    notices = (distribution / 'THIRD_PARTY_LICENSES.txt').read_text()
    require((distribution / 'LICENSE.txt').read_bytes() == (
        ROOT / 'LICENSES/AGPL-3.0-only.txt'
    ).read_bytes(), 'Distribution AGPL text is missing or changed')
    require((distribution / 'SOURCE.txt').stat().st_size, 'Missing source information')
    dependencies = json.loads((ROOT / 'package.json').read_text())['dependencies']
    licensed_fonts = {}
    packages = []
    for name in dependencies:
        if not name.startswith(('@fontsource/', '@fontsource-variable/')):
            continue
        directory = ROOT / 'node_modules' / name
        package = json.loads((directory / 'package.json').read_text())
        license_text = (directory / 'LICENSE').read_text()
        heading = f"{name}@{package['version']} ({package['license']})"
        require(heading in notices and license_text in notices,
                f'Missing exact font copyright/license: {heading}')
        packages.append(heading)
        for extension in ('*.woff2', '*.woff', '*.ttf', '*.otf'):
            for font in directory.rglob(extension):
                licensed_fonts[hashlib.sha256(font.read_bytes()).digest()] = name
    fonts = [p for p in distribution.rglob('*') if p.suffix.lower() in (
        '.woff2', '.woff', '.ttf', '.otf'
    )]
    for font in fonts:
        require(hashlib.sha256(font.read_bytes()).digest() in licensed_fonts,
                f'Font asset has no verified licensed source: {font.relative_to(distribution)}')
    print(f'Distribution licenses verified: {len(fonts)} font assets, '
          f'{len(packages)} font packages, exact original license texts.')


if __name__ == '__main__':
    try:
        check(Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'dist')
    except (AssertionError, OSError, KeyError, ValueError) as error:
        sys.exit(f'Distribution license check failed: {error}')
