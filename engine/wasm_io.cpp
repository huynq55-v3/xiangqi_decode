// Browser I/O for Pikafish: the page pushes UCI commands with uci_send(), the UCI loop
// (running on a pthread thanks to PROXY_TO_PTHREAD) blocks in wasm_getline() until one arrives.
#include <condition_variable>
#include <deque>
#include <mutex>
#include <string>
#include <emscripten/emscripten.h>

namespace {
std::mutex              mu;
std::condition_variable cv;
std::deque<std::string> q;
}

extern "C" EMSCRIPTEN_KEEPALIVE void uci_send(const char* cmd) {
    {
        std::lock_guard<std::mutex> lk(mu);
        q.emplace_back(cmd);
    }
    cv.notify_one();
}

bool wasm_getline(std::string& out) {
    std::unique_lock<std::mutex> lk(mu);
    cv.wait(lk, [] { return !q.empty(); });
    out = std::move(q.front());
    q.pop_front();
    return true;
}
