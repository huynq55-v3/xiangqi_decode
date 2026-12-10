# Giải Mã Cờ Tướng

Phân tích ván cờ tướng kiểu chess.com và giải thích từng nước đi kiểu DecodeChess, **chạy hoàn toàn trong
trình duyệt**: Pikafish biên dịch sang WebAssembly (đa luồng), không cần server. Chỉ cần một host file tĩnh.

- Biểu đồ thế cờ, độ chính xác từng bên, phân loại nước (tuyệt diệu … sai lầm nghiêm trọng), ký hiệu Việt.
- Nút "Giải thích nước này": cây lập luận rút gọn từ Pikafish (nước đi làm gì, đe dọa gì, đối phương có bị
  buộc không, vì sao chưa đi nước đe dọa ngay, nước sai bị trừng phạt ra sao, nước đúng dẫn tới đâu) + các vị
  từ kiểm bằng luật cờ ở cuối diễn biến. Mọi nước trong lời giải thích bấm được để xem trên bàn cờ.
- Kho 135.030 ván cao thủ MoonRiver (tìm theo tên kỳ thủ, giải, ngày) và nhập ván bằng tay.
- Kết quả phân tích / giải thích được lưu trong trình duyệt (IndexedDB); mạng NNUE tải một lần (Cache API).

## Chạy trên máy

```bash
python3 tools/serve.py             # http://localhost:8080  (server tĩnh có header COOP/COEP)
```

Engine, mạng và kho ván đã có sẵn trong repo. Tạo lại kho ván: `python3 tools/build_db.py <file .db3>`;
tải lại mạng: `tools/fetch_net.sh`. Build lại engine (cần [emsdk](https://emscripten.org) ở `~/emsdk`):

```bash
engine/build.sh                    # clone Pikafish ở commit đã ghim, vá I/O cho trình duyệt, biên dịch
```

## Đưa lên web

Cả thư mục `web/` là site tĩnh (kho ván `web/data/` và mạng chia phần `web/engine/net/` nằm sẵn trong repo).

**GitHub Pages** (đã cấu hình): mỗi lần push lên `main`, workflow `.github/workflows/pages.yml` đăng `web/`.
Lần đầu: vào *Settings → Pages → Build and deployment → Source* chọn **GitHub Actions**. Site ở
`https://<user>.github.io/xiangqi_decode/`.

WebAssembly đa luồng cần trang *cross-origin isolated* (header `Cross-Origin-Opener-Policy` và
`Cross-Origin-Embedder-Policy`). GitHub Pages không cho đặt header, nên `web/coi-serviceworker.js` (MIT) gắn
chúng qua service worker: lần mở đầu tiên trang tự tải lại một lần. Trên Cloudflare Pages / Netlify thì
`web/_headers` đặt thẳng header, không cần service worker. Thử như GitHub Pages trên máy:
`python3 tools/serve.py 8081 --plain`.

Mạng NNUE được chia thành phần ≤ 20 MB (Cloudflare Pages giới hạn 25 MB mỗi file, GitHub cảnh báo file > 50 MB).

## Cấu trúc

| | |
|---|---|
| `web/index.html` | giao diện (bàn cờ SVG, biểu đồ, danh sách nước, giải thích) |
| `web/engine-worker.js` | Web Worker chạy Pikafish, tải mạng, chuyển lệnh UCI |
| `web/js/engine.js` | API `analyse(fen, depth, multipv)`; giải thích được ưu tiên trước phân tích ván |
| `web/js/board.js`, `analysis.js` | luật cờ, ký hiệu Việt, phân loại nước, độ chính xác |
| `web/js/explain.js` | bộ giải thích (cây chứng minh + vị từ + văn bản tiếng Việt) |
| `web/js/db.js`, `store.js` | kho ván tĩnh, ván tự nhập, IndexedDB |
| `engine/` | mã vá I/O (`wasm_io.cpp`) và script build |
| `tools/` | build kho ván, chia mạng, server thử, kiểm tra đối chiếu |

## Kiểm tra

- `node tools/parity_rules.mjs` — luật cờ (perft), ký hiệu và phân loại khớp bản Python gốc (`~/wisdom/analyzer`).
- `python3 tools/parity_record.py out.json 4:44 5:23 …` rồi `node tools/parity_replay.mjs out.json` — ghi lại mọi câu trả lời
  của Pikafish khi bản Python giải thích, phát lại cho bản JS: văn bản phải giống hệt.
- `node tools/browser_check.mjs http://localhost:8080/#4 "<biểu thức JS>"` — chạy trang thật trong Chrome headless.

## Giấy phép

Pikafish (mã nguồn) theo GPLv3, nên repo này cũng theo GPLv3 (`LICENSE`). Mạng `pikafish.nnue` có điều khoản riêng
của tác giả Pikafish: **không dùng cho mục đích thương mại khi chưa được phép**. Dữ liệu ván cờ lấy từ kho MoonRiver.
