#!/usr/bin/env bash
# Prints the value for --dart-define=PINNED_CA_PEM_B64 for a host: the ROOT CA certificate(s) its TLS chain ends in,
# base64-encoded. Pin the root (self-signed) rather than a leaf, because leaf certificates rotate every 60-90 days.
#
#   scripts/export-pinned-ca.sh api.example.com            # prints the base64 value (and the roots to stderr)
#   scripts/export-pinned-ca.sh api.example.com --pem      # prints the PEM instead
#
# Run it from a machine that can reach the production host, then record the output and date in docs/security/pins.md.
# Always pin at least two roots (current + backup) before enforcing — see docs/security/mobile-hardening.md §2.
set -euo pipefail

host="${1:?usage: $0 <host> [--pem] [port]}"
mode="b64"; port=443
for arg in "${@:2}"; do
  case "$arg" in
    --pem) mode="pem" ;;
    ''|*[!0-9]*) echo "unknown argument: $arg" >&2; exit 2 ;;
    *) port="$arg" ;;
  esac
done

tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT

# Chain as presented by the server
openssl s_client -connect "$host:$port" -servername "$host" -showcerts </dev/null 2>/dev/null \
  | awk -v dir="$tmp" '/BEGIN CERTIFICATE/{n++; f=sprintf("%s/chain-%02d.pem", dir, n); inc=1} inc{print > f} /END CERTIFICATE/{inc=0; close(f)}'

ls "$tmp"/chain-*.pem >/dev/null 2>&1 || { echo "could not read a certificate chain from $host:$port" >&2; exit 1; }

# Walk to the self-signed root: the last served certificate, or the trust-store root that issued it.
last="$(ls "$tmp"/chain-*.pem | tail -n1)"
subject="$(openssl x509 -in "$last" -noout -subject -nameopt RFC2253 | sed 's/^subject=//')"
issuer="$(openssl x509 -in "$last" -noout -issuer -nameopt RFC2253 | sed 's/^issuer=//')"

if [ "$subject" = "$issuer" ]; then
  root="$last"
else
  hash="$(openssl x509 -in "$last" -noout -issuer_hash)"
  root=""
  for cand in /etc/ssl/certs/"$hash".*; do
    [ -e "$cand" ] && root="$cand" && break
  done
  [ -n "$root" ] || { echo "root issuer of $host not found in /etc/ssl/certs (issuer: $issuer)" >&2; exit 1; }
fi

openssl x509 -in "$root" -noout -subject -enddate -fingerprint -sha256 >&2
if [ "$mode" = "pem" ]; then
  openssl x509 -in "$root"
else
  openssl x509 -in "$root" | base64 | tr -d '\n'; echo
fi
