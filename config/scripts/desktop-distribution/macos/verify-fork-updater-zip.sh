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

# Designated requirements from installed fork v1.4.322, plus its observed Team ID.
legacy_identity='anchor apple generic and certificate leaf[subject.CN] = "Apple Development: eaglenumonewhofightwithme@gmail.com (9QX23H93E3)" and certificate 1[field.1.2.840.113635.100.6.2.1] and certificate leaf[subject.OU] = "PKZGEH2X93"'

verify_bundle() {
  local bundle="$1" expected_id="$2" actual_id
  if [[ ! -d "$bundle" || -L "$bundle" ]]; then
    echo "Missing updater bundle: $bundle" >&2
    return 1
  fi
  if ! actual_id="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$bundle/Contents/Info.plist")" ||
    [[ "$actual_id" != "$expected_id" ]]; then
    echo "Unexpected Info.plist bundle ID in $bundle (expected $expected_id)" >&2
    return 1
  fi
  if ! /usr/bin/codesign --verify --deep --strict --all-architectures "$bundle"; then
    echo "Invalid updater code signature: $expected_id" >&2
    return 1
  fi
  if ! /usr/bin/codesign --verify --strict --all-architectures \
    "-R=identifier \"$expected_id\" and $legacy_identity" "$bundle"; then
    echo "Incompatible v1.4.322 signing requirement: $expected_id" >&2
    return 1
  fi
  if ! /usr/bin/codesign --verify --strict --all-architectures \
    "-R=certificate leaf = H\"$fingerprint\"" "$bundle"; then
    echo "Unexpected release certificate: $expected_id" >&2
    return 1
  fi
  echo "Verified updater bundle: $expected_id"
}

app="$extracted/Orca.app"
# Check the helper directly before deep verification of its enclosing app.
verify_bundle "$app/Contents/Resources/Orca Computer Use.app" com.stablyai.orca.computer-use
verify_bundle "$app" com.stablyai.orca
