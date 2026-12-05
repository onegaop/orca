#!/bin/bash
set -euo pipefail

if [[ $# -ne 2 || ! "$2" =~ ^[[:xdigit:]]{40}$ ]]; then
  echo "Usage: $0 <path-to-Orca.app> <signing-certificate-sha1>" >&2
  exit 2
fi

app="$1"
fingerprint="$2"

# Designated requirements from installed fork v1.4.322, plus its observed Team ID.
legacy_identity='anchor apple generic and certificate leaf[subject.CN] = "Apple Development: eaglenumonewhofightwithme@gmail.com (9QX23H93E3)" and certificate 1[field.1.2.840.113635.100.6.2.1] and certificate leaf[subject.OU] = "PKZGEH2X93"'

verify_bundle() {
  local bundle="$1" expected_id="$2" actual_id designated
  if [[ ! -d "$bundle" || -L "$bundle" ]]; then
    echo "Missing signed app bundle: $bundle" >&2
    return 1
  fi
  if ! actual_id="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$bundle/Contents/Info.plist")" ||
    [[ "$actual_id" != "$expected_id" ]]; then
    echo "Unexpected Info.plist bundle ID in $bundle (expected $expected_id)" >&2
    return 1
  fi
  if ! /usr/bin/codesign --verify --deep --strict --all-architectures "$bundle"; then
    echo "Invalid code signature: $expected_id" >&2
    return 1
  fi
  if ! /usr/bin/codesign --verify --strict --all-architectures \
    "-R=identifier \"$expected_id\" and $legacy_identity" "$bundle"; then
    echo "Incompatible fork signing requirement: $expected_id" >&2
    return 1
  fi
  if ! /usr/bin/codesign --verify --strict --all-architectures \
    "-R=certificate leaf = H\"$fingerprint\"" "$bundle"; then
    echo "Unexpected release certificate: $expected_id" >&2
    return 1
  fi
  if ! designated="$(/usr/bin/codesign -d -r - "$bundle" 2>&1)" ||
    grep -q 'cdhash' <<<"$designated" ||
    ! grep -Fq "identifier \"$expected_id\"" <<<"$designated"; then
    echo "Ad-hoc or missing designated requirement in $bundle" >&2
    return 1
  fi
  echo "Verified signed bundle: $expected_id ($bundle)"
}

# Check nested helpers directly before deep verification of the enclosing app.
verify_bundle "$app/Contents/Resources/Orca Computer Use.app" com.stablyai.orca.computer-use
arch="$(/usr/bin/lipo -archs "$app/Contents/MacOS/Orca")"
case "$arch" in
  arm64) rg_arch=arm64; foreign_rg_arch=x64 ;;
  x86_64) rg_arch=x64; foreign_rg_arch=arm64 ;;
  *) echo "Unexpected Orca executable architecture: $arch" >&2; exit 1 ;;
esac
rg_dir="$app/Contents/Resources/ripgrep"
if [[ -e "$rg_dir/darwin-$foreign_rg_arch/rg" || -L "$rg_dir/darwin-$foreign_rg_arch/rg" ||
      ! -x "$rg_dir/darwin-$rg_arch/rg" ||
      "$(/usr/bin/lipo -archs "$rg_dir/darwin-$rg_arch/rg")" != "$arch" ]]; then
  echo "Unexpected desktop ripgrep layout for $arch" >&2
  exit 1
fi
echo "Verified desktop ripgrep architecture: $arch"
if [[ -d "$app/Contents/Helpers/Orca Agents.app" ]]; then
  verify_bundle "$app/Contents/Helpers/Orca Agents.app" com.stablyai.orca
  if [[ "$(/usr/bin/lipo -archs "$app/Contents/Helpers/Orca Agents.app/Contents/MacOS/Orca Agents")" != "$arch" ]]; then
    echo "Orca Agents executable architecture differs from Orca ($arch)" >&2
    exit 1
  fi
fi
verify_bundle "$app" com.stablyai.orca
