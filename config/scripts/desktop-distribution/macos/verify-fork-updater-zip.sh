#!/bin/bash
set -euo pipefail

if [[ $# -ne 2 || ! "$2" =~ ^[[:xdigit:]]{40}$ ]]; then
  echo "Usage: $0 <arm64-updater.zip> <signing-certificate-sha1>" >&2
  exit 2
fi

archive="$1"
fingerprint="$2"
umask 077
extracted="$(/usr/bin/mktemp -d "${TMPDIR:-/tmp}/orca-updater-verify.XXXXXXXX")"
trap 'rm -rf -- "$extracted"' EXIT
/usr/bin/ditto -x -k "$archive" "$extracted"

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
bash "$script_dir/verify-fork-mac-app-signature.sh" "$extracted/Orca.app" "$fingerprint"
