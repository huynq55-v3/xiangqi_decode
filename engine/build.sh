#!/usr/bin/env bash
# Build Pikafish for the browser: engine/dist/pikafish.{js,wasm}
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
PIKAFISH_COMMIT=908ef41bfba45b56c3379cbf8e4d88058fcb02aa  # the net in web/engine/net must match this source
vendor="$here/../vendor/pikafish"
if [ ! -d "$vendor" ]; then
  git clone -q https://github.com/official-pikafish/Pikafish.git "$vendor"
fi
git -C "$vendor" checkout -q "$PIKAFISH_COMMIT" 2>/dev/null || { git -C "$vendor" fetch -q origin "$PIKAFISH_COMMIT" && git -C "$vendor" checkout -q "$PIKAFISH_COMMIT"; }
src="$vendor/src"
source "${EMSDK:-$HOME/emsdk}/emsdk_env.sh" >/dev/null
cp "$here/wasm_io.cpp" "$src/wasm_io.cpp"
# read UCI commands from the page instead of stdin
grep -q wasm_getline "$src/uci.cpp" || python3 - "$src/uci.cpp" <<'PY'
import sys
p = sys.argv[1]; s = open(p).read()
s = s.replace('#include "uci.h"', '#include "uci.h"\n\n#ifdef __EMSCRIPTEN__\nbool wasm_getline(std::string& out);\n#endif', 1)
s = s.replace("&& !getline(std::cin, cmd))", "#ifdef __EMSCRIPTEN__\n            && !wasm_getline(cmd))\n#else\n            && !getline(std::cin, cmd))\n#endif", 1)
open(p, "w").write(s)
PY
cd "$src"
# no make needed: same flags as the Makefile's ARCH=wasm32 build
CXXFLAGS="-std=c++17 -fno-exceptions -O3 -DNDEBUG -funroll-loops -fno-stack-protector -DIS_64BIT -DNO_PREFETCH \
  -DUSE_POPCNT -DUSE_SSE41 -DUSE_SSSE3 -DUSE_SSE2 -msse -msse2 -mssse3 -msse4.1 -msimd128 -pthread -DUSE_SLOPPY_ATOMICS \
  -DARCH=wasm32 ${EXTRA_CXXFLAGS:-}"
obj="$here/obj"; mkdir -p "$obj"
srcs=$(find . -path ./universal -prune -o -name '*.cpp' -print | sed 's|^\./||')
export CXXFLAGS obj
echo "$srcs" | xargs -P"$(nproc)" -I{} sh -c 'o="$obj/$(echo {} | tr / _).o"; [ "$o" -nt {} ] || em++ $CXXFLAGS -c {} -o "$o"' 
em++ $CXXFLAGS "$obj"/*.o -o pikafish.js -O3 -pthread \
  -sPROXY_TO_PTHREAD -sEXIT_RUNTIME=0 -sMODULARIZE -sEXPORT_NAME=Pikafish -sEXPORT_ES6=0 \
  -sEXPORTED_FUNCTIONS=_main,_uci_send -sEXPORTED_RUNTIME_METHODS=ccall,FS,callMain \
  -sENVIRONMENT=web,worker,node -sPTHREAD_POOL_SIZE=8 -sINITIAL_MEMORY=256MB -sMAXIMUM_MEMORY=2GB \
  -sALLOW_MEMORY_GROWTH -sSTACK_SIZE=3MB -sINVOKE_RUN=0
mkdir -p "$here/dist"
cp pikafish.js pikafish.wasm "$here/dist/"
cp pikafish.js pikafish.wasm "$here/../web/engine/"
ls -la "$here/dist"
