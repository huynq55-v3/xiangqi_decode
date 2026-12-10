#!/usr/bin/env bash
# Download the Pikafish net that matches the pinned engine source and split it for static hosting.
set -euo pipefail
cd "$(dirname "$0")/.."
WANT=071aefc0730e1248  # first 16 hex of sha256 of the net the engine was tested with
mkdir -p vendor/net
[ -f vendor/net/pikafish.nnue ] || curl -fL -o vendor/net/pikafish.nnue \
  https://github.com/official-pikafish/Networks/releases/download/master-net/pikafish.nnue
GOT=$(sha256sum vendor/net/pikafish.nnue | cut -c1-16)
[ "$GOT" = "$WANT" ] || echo "cảnh báo: mạng tải về ($GOT) khác mạng đã thử ($WANT); hãy chạy lại engine/build.sh với mã nguồn Pikafish khớp mạng mới" >&2
python3 tools/split_net.py
