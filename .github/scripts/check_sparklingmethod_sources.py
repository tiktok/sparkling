#!/usr/bin/env python3
"""Compare canonical SparklingMethod source and test trees before syncing."""

import argparse
import hashlib
import json
import os
import re
from pathlib import Path


def inventory(root, platform='ios'):
    files = {}
    sections = ('src',) if platform == 'android' else ('Sources', 'Tests')
    for name in sections:
        section = root / name
        if section.is_symlink() or not section.is_dir():
            raise ValueError(f'Missing or invalid {name} directory in {root}')
        section_count = 0
        for directory, subdirs, names in os.walk(section):
            for entry in subdirs + names:
                path = Path(directory) / entry
                if path.is_symlink():
                    raise ValueError(f'Symlink in shared tree: {path.relative_to(root)}')
                if entry in subdirs:
                    continue
                if not path.is_file():
                    raise ValueError(f'Non-regular file: {path.relative_to(root)}')
                relative = path.relative_to(root).as_posix()
                files[relative] = hashlib.sha256(path.read_bytes()).hexdigest()
                section_count += 1
        if section_count == 0:
            raise ValueError(f'Empty {name} directory in {root}')
    return files


def digest(files):
    encoded = json.dumps(files, sort_keys=True, separators=(',', ':')).encode()
    return hashlib.sha256(encoded).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('exported', type=Path, help='Trusted internal OSS export root')
    parser.add_argument('public', type=Path, nargs='?', help='Public SparklingMethod platform package root')
    parser.add_argument('--platform', choices=('ios', 'android'), default='ios',
                        help='Inventory: iOS Sources and Tests, or Android src')
    parser.add_argument('--expect-sha256', help='Check a single candidate against the expected digest')
    args = parser.parse_args()
    if (args.public is None) == (args.expect_sha256 is None):
        parser.error('Provide a second tree or --expect-sha256')
    if args.expect_sha256 is not None and not re.fullmatch(r'[0-9a-f]{64}', args.expect_sha256):
        parser.error('--expect-sha256 must be a lowercase SHA-256 digest')
    try:
        internal = inventory(args.exported, args.platform)
        if args.expect_sha256 is not None:
            actual = digest(internal)
            print(json.dumps({'file_count': len(internal), 'sha256': actual}))
            if actual != args.expect_sha256:
                parser.exit(1, 'Candidate does not match the expected shared source digest\n')
            return 0
        public = inventory(args.public, args.platform)
    except (OSError, ValueError) as error:
        parser.exit(2, f'{error}\n')

    result = {
        'internal_file_count': len(internal),
        'public_file_count': len(public),
        'internal_sha256': digest(internal),
        'public_sha256': digest(public),
        'internal_only': sorted(internal.keys() - public.keys()),
        'public_only': sorted(public.keys() - internal.keys()),
        'different': sorted(path for path in internal.keys() & public.keys()
                            if internal[path] != public[path]),
    }
    print(json.dumps(result, indent=2))
    return int(internal != public)


if __name__ == '__main__':
    raise SystemExit(main())
