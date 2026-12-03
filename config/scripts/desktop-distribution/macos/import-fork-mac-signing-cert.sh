#!/bin/bash
set -euo pipefail

cert_b64="${CERT_B64:-}"
cert_pass="${CERT_PASS:-}"
cert_identity="${CERT_IDENTITY:-}"

if [[ -z "$cert_b64" && -z "$cert_pass" ]]; then
  echo "signed=false" >>"$GITHUB_OUTPUT"
  echo "CSC_IDENTITY_AUTO_DISCOVERY=false" >>"$GITHUB_ENV"
  echo "::notice::未配置 MAC_CERT_P12_BASE64 / MAC_CERT_PASSWORD，本次将使用 ad-hoc 签名构建。"
  exit 0
fi

if [[ -z "$cert_b64" || -z "$cert_pass" ]]; then
  echo "::error::MAC_CERT_P12_BASE64 和 MAC_CERT_PASSWORD 必须一起配置。"
  exit 1
fi

keychain_path="$RUNNER_TEMP/orca-signing.keychain-db"
keychain_pass="$(openssl rand -hex 24)"
p12_path="$RUNNER_TEMP/orca-cert.p12"
umask 077
trap 'rm -f "$p12_path"' EXIT

printf '%s' "$cert_b64" | base64 --decode >"$p12_path"
security create-keychain -p "$keychain_pass" "$keychain_path"
echo "keychain_path=$keychain_path" >>"$GITHUB_OUTPUT"
security set-keychain-settings -lut 3600 "$keychain_path"
security unlock-keychain -p "$keychain_pass" "$keychain_path"
security import "$p12_path" -P "$cert_pass" -A -t cert -f pkcs12 -k "$keychain_path"
security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$keychain_pass" "$keychain_path"
security list-keychains -d user -s "$keychain_path" login.keychain-db
identities="$(security find-identity -v -p codesigning "$keychain_path")"
identity_pattern='^[[:space:]]*[0-9]+\) ([0-9A-F]{40}) "([^"]+)"$'
fingerprint=""
while IFS= read -r line; do
  if [[ "$line" =~ $identity_pattern ]]; then
    if [[ -z "$cert_identity" || "$cert_identity" == "${BASH_REMATCH[2]}" || "$cert_identity" == "${BASH_REMATCH[1]}" ]]; then
      fingerprint="${BASH_REMATCH[1]}"
      break
    fi
  fi
done <<<"$identities"

if [[ -z "$fingerprint" ]]; then
  echo "::error::证书已导入但未找到匹配的有效签名身份。请检查证书私钥和 MAC_CERT_IDENTITY（如已设置）。"
  exit 1
fi

echo "signed=true" >>"$GITHUB_OUTPUT"
echo "fingerprint=$fingerprint" >>"$GITHUB_OUTPUT"
echo "CSC_NAME=$fingerprint" >>"$GITHUB_ENV"
echo "ORCA_COMPUTER_MACOS_SIGN_IDENTITY=$fingerprint" >>"$GITHUB_ENV"
