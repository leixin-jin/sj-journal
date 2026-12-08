"""Build the redistributable source ZIP using an explicit allowlist."""
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile


ROOT = Path(__file__).resolve().parent
SOURCE_FILES = (
    '.gitignore',
    'LICENSE',
    'README.md',
    'Start-Journal.cmd',
    'package_source.py',
    'docs/PLAN.md',
    'docs/PRODUCT-REVIEW.md',
    'docs/overview.png',
    'dist/index.html',
    'dist/journal.css',
    'dist/journal.js',
    'dist/mark.svg',
    'dist/kit.css',
    'dist/manrope.woff2',
    'dist/manrope-LICENSE.txt',
    'dist/select-ui.js',
    'dist/studio.css',
    'dist/accounts.css',
    'dist/help.css',
    'dist/help.js',
    'dist/help-content.js',
    'dist/prop-input.js',
    'dist/prop-rules.js',
    'dist/prop-extra.js',
    'dist/rule-library.js',
    'dist/journal-han.woff2',
    'dist/journal-serif.woff2',
    'dist/journal-mono.woff2',
    'dist/journal-han-LICENSE.txt',
    'dist/journal-serif-LICENSE.txt',
    'dist/journal-mono-LICENSE.txt',
    'server/calendar.mjs',
    'server/index.mjs',
    'server/rule-documents.mjs',
    'server/sync.mjs',
    'dist/sync.js',
    'schema.sql',
    'wrangler.jsonc',
    'scripts/build-worker.mjs',
    'scripts/preview.mjs',
    'scripts/subset-fonts.py',
    'tests/prop-rules.mjs',
)


def main():
    target = ROOT / 'dist/sj-journal-source.zip'
    temporary = target.with_suffix('.tmp')
    with ZipFile(temporary, 'w', compression=ZIP_DEFLATED) as archive:
        for name in SOURCE_FILES:
            archive.write(ROOT / name, 'sj-journal/' + name)
    with ZipFile(temporary) as archive:
        if archive.testzip() is not None:
            raise RuntimeError('Could not validate source archive')
    temporary.replace(target)
    print(target)


if __name__ == '__main__':
    main()
