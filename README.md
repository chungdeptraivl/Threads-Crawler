# Threads Auto Crawler

Tự động thu thập bài đăng công khai từ các trang Threads (caption, ảnh/video, URL, tác giả, thời gian đăng), chống trùng lặp, lưu vào **Google Sheets** và (tuỳ chọn) lưu media lâu dài trên **Google Drive**. Chạy tự động **2 tiếng/lần** bằng **GitHub Actions**. Không dùng database.

---

## Mục lục

1. [Cách hệ thống hoạt động](#1-cách-hệ-thống-hoạt-động)
2. [Giới hạn đã kiểm chứng (quan trọng)](#2-giới-hạn-đã-kiểm-chứng-quan-trọng)
3. [Hướng dẫn triển khai từng bước](#3-hướng-dẫn-triển-khai-từng-bước)
4. [Cấu trúc Google Sheets](#4-cấu-trúc-google-sheets)
5. [Cấu hình (biến môi trường)](#5-cấu-hình-biến-môi-trường)
6. [Lệnh có sẵn](#6-lệnh-có-sẵn)
7. [Kiến trúc mã nguồn](#7-kiến-trúc-mã-nguồn)
8. [Xử lý sự cố](#8-xử-lý-sự-cố)

---

## 1. Cách hệ thống hoạt động

```
GitHub Actions (scheduler.yml, 2 tiếng/lần)
        │
        ▼
 Đọc CONFIG sheet ──► Danh sách page ACTIVE
        │
        ▼  (mỗi page, lỗi page này không làm dừng page khác)
 Chromium (Playwright) mở https://www.threads.com/@user
        │   đọc dữ liệu JSON có cấu trúc mà trang tải về
        │   (data island + GraphQL) – không phụ thuộc CSS selector
        ▼
 Chống trùng (post_id → URL chuẩn hoá) với dữ liệu POSTS sheet
        │   NEW → thêm dòng │ thiếu dữ liệu → cập nhật dòng cũ │ đầy đủ → bỏ qua
        ▼
 (tuỳ chọn) Tải ảnh/video → Google Drive  ThreadsCrawler/<page>/<post_id>/image_001.jpg
        │
        ▼
 Ghi POSTS theo batch ─► cập nhật CONFIG ─► ghi LOGS
```

**Incremental crawling**: lần đầu đọc tới `CRAWLER_MAX_POSTS` bài. Những lần sau, khi gặp liên tiếp `CRAWLER_STOP_AFTER_EXISTING` bài đã lưu đầy đủ thì dừng cuộn (bài ghim được bỏ qua khi đếm). Bài còn thiếu media hoặc bị lỗi được mở lại theo permalink để lấy URL media mới, tối đa `CRAWLER_RETRY_INCOMPLETE_LIMIT` bài mỗi page mỗi lần chạy.

**Quy tắc chống trùng (spec §4.4):**

| Trường hợp | Hành động |
|---|---|
| Bài chưa có | Thêm 1 dòng mới (+ lưu media lên Drive nếu bật) |
| Đã có, đầy đủ | Bỏ qua, không tải lại media |
| Đã có, thiếu ảnh/video | Lấy phần media còn thiếu, cập nhật **đúng dòng cũ** |
| Đã có, thiếu caption/thông tin | Cập nhật dòng cũ (không bao giờ xoá dữ liệu đã có) |
| Lỗi tải media | `CRAWL_STATUS = MEDIA_ERROR` + `ERROR_MESSAGE`, tự thử lại lần sau |

---

## 2. Giới hạn đã kiểm chứng (quan trọng)

Các giới hạn dưới đây đã được **kiểm thử thực tế** với `https://www.threads.net/@oaao.studio` (tháng 12/2026):

| Nội dung | Kết quả thực tế |
|---|---|
| `threads.net` | Tự chuyển hướng sang `threads.com` (crawler tự chuẩn hoá) |
| Xem **không đăng nhập** | Đọc được khoảng **15 bài mới nhất** mỗi profile. Sau đó Threads hiện “Log in to see more…” → crawler **dừng an toàn**, ghi trạng thái `LOGIN_WALL` |
| Trang chi tiết bài (permalink) | Xem được khi không đăng nhập (dùng để lấy lại media cho bài thiếu) |
| Caption | Lấy chính xác, giữ nguyên xuống dòng và emoji |
| Ảnh | Lấy bản có độ phân giải cao nhất giữ đúng tỉ lệ gốc (không lấy thumbnail vuông) |
| Video | Lấy URL `.mp4` trực tiếp (`video_versions`). Nếu Threads không cung cấp, **không** dùng thumbnail thay thế; bài được đánh dấu `INCOMPLETE` |
| Profile không tồn tại / riêng tư | Threads chuyển sang `/login` → trạng thái `LOGIN_REQUIRED` |
| URL media gốc (CDN) | Có chữ ký và **hết hạn sau vài ngày** → bật Google Drive nếu cần lưu lâu dài |

**Hệ quả:** khi chạy 2 tiếng/lần, chế độ không đăng nhập vẫn bắt kịp **mọi bài mới**, miễn là page không đăng quá khoảng 15 bài trong 2 tiếng. Nhưng chế độ này **không** lấy được các bài cũ hơn khoảng 15 bài gần nhất.

**Muốn lấy lịch sử cũ hơn**, có 2 cách hợp lệ:

1. **Dùng phiên đăng nhập của chính bạn** (`npm run auth:threads`): bạn tự đăng nhập trong cửa sổ trình duyệt, crawler chỉ lưu cookie phiên để dùng lại. Lưu ý: tự động hoá trên tài khoản có thể trái Điều khoản của Threads/Meta, nên dùng tài khoản phụ và tần suất vừa phải. Crawler **không** tự điền mật khẩu và **không** vượt CAPTCHA/checkpoint.
2. **API chính thức**: [Threads API](https://developers.facebook.com/docs/threads) của Meta (quyền `threads_basic` cho bài của chính bạn; `threads_profile_discovery` cho profile công khai khác khi app được Meta duyệt). Đây là nguồn ổn định và đúng điều khoản nhất nếu bạn đủ điều kiện.

Crawler chỉ đọc dữ liệu công khai hoặc dữ liệu tài khoản của bạn được phép xem. Nó không vượt qua xác thực, CAPTCHA hay quyền riêng tư.

---

## 3. Hướng dẫn triển khai từng bước

### Bước 1 – Cài Node.js
Cài **Node.js 22 trở lên** từ https://nodejs.org (bản LTS). Kiểm tra:
```bash
node -v   # v22.x hoặc mới hơn
```

### Bước 2 – Clone repository
```bash
git clone https://github.com/<tai-khoan>/threads-auto-crawler.git
cd threads-auto-crawler
```

### Bước 3 – Cài dependencies
```bash
npm install
npx playwright install chromium
npm test            # 71 unit test phải PASS
```

### Bước 4 – Tạo Google Cloud Project
1. Mở https://console.cloud.google.com → thanh trên cùng → **Select a project** → **New Project**.
2. Đặt tên (vd. `threads-crawler`) → **Create** → chọn project vừa tạo.

### Bước 5 – Bật Google Sheets API
**APIs & Services → Library** → tìm **Google Sheets API** → **Enable**.

### Bước 6 – Bật Google Drive API
**APIs & Services → Library** → tìm **Google Drive API** → **Enable**. Cần bật API này ngay cả khi chưa dùng Drive.

### Bước 7 – Tạo Service Account
1. **IAM & Admin → Service Accounts → + Create service account**.
2. Tên: `threads-crawler` → **Create and continue** → bỏ qua phần role → **Done**.
3. Bấm vào service account vừa tạo → tab **Keys** → **Add key → Create new key → JSON** → **Create**. Một file `.json` sẽ được tải về.
4. Tạo thư mục `.auth` trong project, chép file đó vào thành `.auth/service-account.json`. Thư mục `.auth/` đã được git-ignore.
5. Ghi lại email của service account (dạng `threads-crawler@<project>.iam.gserviceaccount.com`).

> Nếu tổ chức chặn tạo key (policy `iam.disableServiceAccountKeyCreation`), cần nhờ quản trị Google Workspace cho phép, hoặc dùng project thuộc tài khoản Gmail cá nhân.

### Bước 8 – Tạo Google Spreadsheet
Mở https://sheets.new, đặt tên (vd. `Threads Crawler`). ID nằm trong URL:
`https://docs.google.com/spreadsheets/d/`**`1AbC...xyz`**`/edit`. Không cần tạo sheet hay cột vì crawler tự tạo `POSTS`, `CONFIG`, `LOGS`.

### Bước 9 – Chia sẻ Spreadsheet cho Service Account
Trong Spreadsheet: **Share** → dán email service account → quyền **Editor** → bỏ tick “Notify people” → **Share**.

### Bước 10 – Chia sẻ thư mục Google Drive (nếu lưu media)
Service account **không có dung lượng lưu trữ riêng**, nên **không thể** upload vào “My Drive” cá nhân (lỗi `storageQuotaExceeded`). Chọn **một** trong hai cách:

**Cách A – Shared Drive** (cần Google Workspace, ví dụ tài khoản trường/công ty):
1. Drive → **Shared drives → New** → tạo Shared Drive (vd. `Threads Media`).
2. **Manage members** → thêm email service account, quyền **Content manager**.
3. Tạo một thư mục trong Shared Drive, mở nó và copy ID từ URL `https://drive.google.com/drive/folders/`**`<ID>`**.
4. Đặt `GOOGLE_DRIVE_AUTH_MODE=service_account`.

**Cách B – OAuth bằng tài khoản Google của bạn** (dùng được với Gmail cá nhân, dung lượng tính vào Drive của bạn):
1. Cloud Console → **APIs & Services → OAuth consent screen**: User type **External** (hoặc Internal nếu là Workspace) → điền tên app và email → thêm chính email của bạn vào **Test users**.
   - Ở trạng thái *Testing*, refresh token **hết hạn sau 7 ngày**. Muốn dùng lâu dài, bấm **Publish app** (app chỉ dùng cho chính bạn, có thể bỏ qua bước Google xác minh; khi cấp quyền sẽ thấy cảnh báo “unverified”, chọn *Advanced → Go to …*).
2. **Credentials → + Create credentials → OAuth client ID → Application type: Desktop app** → Create. Copy **Client ID** và **Client secret** vào `.env`.
3. Tạo một thư mục trong My Drive, copy ID từ URL.
4. Chạy `npm run auth:drive-oauth`, mở link được in ra, đăng nhập và cho phép truy cập, rồi copy `GOOGLE_OAUTH_REFRESH_TOKEN=...` vào `.env`.
5. Đặt `GOOGLE_DRIVE_AUTH_MODE=oauth`.

### Bước 11 – Cấu hình file `.env`
```bash
cp .env.example .env
```
Điền tối thiểu:
```ini
GOOGLE_SERVICE_ACCOUNT_JSON=./.auth/service-account.json
GOOGLE_SPREADSHEET_ID=1AbC...xyz
THREADS_PAGES=["https://www.threads.net/@oaao.studio"]
ENABLE_GOOGLE_DRIVE=false          # true + GOOGLE_DRIVE_FOLDER_ID nếu lưu media
```
Kiểm tra kết nối Google bằng lệnh ghi/đọc thật:
```bash
npm run setup:google
```
Lệnh này tạo 3 sheet và header, đọc POSTS, đưa `THREADS_PAGES` vào CONFIG, ghi một dòng `SETUP_CHECK` vào LOGS. Nếu bật Drive, nó còn upload rồi xoá một file thử.

### Bước 12 – Chạy crawler local
```bash
npm run crawl
```
Đặt `CRAWLER_HEADLESS=false` để xem trình duyệt hoạt động. Exit code: `0` thành công, `2` có page lỗi, `1` lỗi cấu hình/Google.

*(Tuỳ chọn)* Lấy thêm bài cũ bằng phiên đăng nhập của bạn:
```bash
npm run auth:threads   # cửa sổ Chromium mở ra → bạn tự đăng nhập Threads
# thêm vào .env:
THREADS_AUTH_STATE=./.auth/threads-auth-state.json
```

### Bước 13 – Kiểm tra dữ liệu trong Google Sheets
- **POSTS**: mỗi bài một dòng; `CRAWL_STATUS = COMPLETE` là hoàn tất.
- **CONFIG**: `LAST_CRAWL_STATUS`, ví dụ `LOGIN_WALL: Collected 15 newest posts…`.
- **LOGS**: mỗi page một dòng `CRAWL_PAGE`, cuối mỗi lần chạy có một dòng `RUN_SUMMARY`.

Chạy `npm run crawl` lần nữa: số dòng trong POSTS **không tăng**, LOGS ghi `POSTS_SKIPPED`.

### Bước 14 – Đẩy code lên GitHub
Tạo repository **Private** trên GitHub, rồi:
```bash
git init
git add .
git commit -m "Threads Auto Crawler"
git branch -M main
git remote add origin https://github.com/<tai-khoan>/threads-auto-crawler.git
git push -u origin main
```
Kiểm tra `.env` và `.auth/` **không** có trong commit (`git status` không được liệt kê chúng).

### Bước 15 – Cấu hình GitHub Secrets
Repository → **Settings → Secrets and variables → Actions → New repository secret**:

| Secret | Giá trị | Bắt buộc |
|---|---|---|
| `GOOGLE_SERVICE_ACCOUNT_JSON` | **Toàn bộ nội dung** file JSON key | ✔ |
| `GOOGLE_SPREADSHEET_ID` | ID spreadsheet | ✔ |
| `THREADS_PAGES` | `["https://www.threads.net/@oaao.studio"]` | Lần đầu (sau đó quản lý bằng CONFIG) |
| `ENABLE_GOOGLE_DRIVE` | `true` / `false` | |
| `GOOGLE_DRIVE_FOLDER_ID` | ID thư mục Drive | Khi bật Drive |
| `GOOGLE_DRIVE_AUTH_MODE` | `service_account` / `oauth` | Khi bật Drive |
| `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `GOOGLE_OAUTH_REFRESH_TOKEN` | Từ Bước 10B | Khi `oauth` |
| `THREADS_AUTH_STATE` | Nội dung file `.auth/threads-auth-state.json` | Tuỳ chọn |
| `CRAWLER_MAX_POSTS` | vd. `100` | Tuỳ chọn |

Nếu dùng GitHub CLI: `gh secret set GOOGLE_SERVICE_ACCOUNT_JSON < .auth/service-account.json`.

### Bước 16 – Bật GitHub Actions
Tab **Actions** → nếu thấy thông báo, bấm **I understand my workflows, go ahead and enable them**.

### Bước 17 – Chạy workflow thủ công
**Actions → Threads Crawler → Run workflow**. Có thể nhập `max_posts` hoặc `log_level=debug`. Sau khi chạy xong, kiểm tra log và tải artifact `crawler-logs-*`. Dấu ✔ xanh tương ứng exit code `0`.

### Bước 18 – Kiểm tra lịch tự động 2 tiếng/lần
Workflow **Scheduler** chạy liên tục và tự canh giờ, vì lịch `schedule` của GitHub hay bỏ lượt hàng giờ liền:
- Cào dữ liệu lúc 07:00, 09:00, 11:00, … giờ Việt Nam; gọi web đăng bài mỗi 5 phút để đúng khung giờ.
- Mỗi lần chạy khoảng 5 tiếng rưỡi rồi tự mở lần kế tiếp. **Scheduler Watchdog** bật lại nếu chuỗi bị đứt; Vercel Cron gọi đăng bài mỗi giờ làm dự phòng.
- Muốn dừng hẳn: tắt (Disable) cả hai workflow **Scheduler** và **Scheduler Watchdog**, rồi hủy lần đang chạy. Sau khi bật lại, chạy tay **Scheduler** một lần.
- Workflow chạy liên tục nên chỉ hợp với repo **public** (phút Actions miễn phí). Watchdog bị GitHub tắt sau **60 ngày** không có commit; Scheduler thì không.
- `concurrency` đảm bảo không có hai phiên crawler ghi cùng lúc; `timeout-minutes: 60` tránh chạy vô hạn.

---

## 4. Cấu trúc Google Sheets

**POSTS**: `POST_ID | PAGE_USERNAME | AUTHOR_USERNAME | POST_URL | CAPTION | MEDIA_TYPE | MEDIA_COUNT | MEDIA_URLS | DRIVE_MEDIA_URLS | POSTED_AT | CRAWLED_AT | CRAWL_STATUS | ERROR_MESSAGE`
- `MEDIA_URLS`, `DRIVE_MEDIA_URLS`: mảng JSON theo đúng thứ tự hiển thị.
- `MEDIA_TYPE`: `IMAGE` / `VIDEO` / `MIXED` / `TEXT`.
- `CRAWL_STATUS`: `COMPLETE` / `INCOMPLETE` (Threads chưa cung cấp URL) / `MEDIA_ERROR` (tải hoặc upload lỗi, sẽ thử lại).
- Dữ liệu ghi ở chế độ RAW: caption bắt đầu bằng `=` hoặc `+` không bị hiểu thành công thức.
- Thời gian theo chuẩn ISO‑8601 UTC.

**CONFIG**: `PAGE_URL | PAGE_USERNAME | STATUS | LAST_CRAWLED_AT | TOTAL_POSTS | LAST_CRAWL_STATUS`
- Thêm page: thêm một dòng với URL, để `STATUS` trống hoặc ghi `ACTIVE`.
- Tạm dừng: đặt `STATUS = INACTIVE`. Xoá page: xoá dòng. Lưu ý: page vẫn có trong secret `THREADS_PAGES` sẽ được thêm lại, nên muốn bỏ hẳn thì dùng `INACTIVE` hoặc sửa cả secret.

**LOGS**: `TIMESTAMP | PAGE_URL | ACTION | POSTS_FOUND | POSTS_NEW | POSTS_UPDATED | POSTS_SKIPPED | ERRORS | EXECUTION_STATUS`

Trạng thái page: `SUCCESS`, `LOGIN_WALL` (đọc được phần công khai rồi dừng an toàn), `LOGIN_REQUIRED`, `NO_POSTS`, `STRUCTURE_CHANGED` (Threads đổi định dạng, cần cập nhật extractor), `ERROR`.

**Lưu ý:** không sắp xếp hay xoá dòng của POSTS trong lúc crawler đang chạy. Crawler kiểm tra lại vị trí dòng trước khi ghi và từ chối ghi nếu dòng không khớp, nhưng thao tác như vậy vẫn có thể làm lần chạy đó báo lỗi. Muốn lọc hoặc sắp xếp, hãy dùng *Filter view*.

---

## 5. Cấu hình (biến môi trường)

Xem chi tiết và giá trị mặc định trong [.env.example](.env.example). Toàn bộ cấu hình được kiểm tra bằng Zod khi khởi động; sai giá trị thì dừng ngay và báo rõ lỗi. Các giá trị JSON bí mật (`GOOGLE_SERVICE_ACCOUNT_JSON`, `THREADS_AUTH_STATE`) nhận được ở dạng JSON thô, base64 hoặc đường dẫn file.

---

## 6. Lệnh có sẵn

| Lệnh | Mô tả |
|---|---|
| `npm run crawl` | Chạy crawler (TypeScript trực tiếp) |
| `npm run build` / `npm start` | Build ra `dist/` rồi chạy (cách GitHub Actions dùng) |
| `npm test` | Unit test và test tích hợp với storage giả lập (không cần mạng) |
| `npm run test:live` | Test trực tiếp trên Threads thật (`LIVE_TEST_PAGE=...`) để phát hiện Threads đổi cấu trúc |
| `npm run typecheck` | Kiểm tra TypeScript strict |
| `npm run setup:google` | Kiểm tra đọc/ghi Google Sheets và Drive thật |
| `npm run auth:threads` | Lưu phiên Threads do bạn tự đăng nhập (tuỳ chọn) |
| `npm run auth:drive-oauth` | Lấy refresh token cho Drive chế độ OAuth |

---

## 7. Kiến trúc mã nguồn

```
src/
├── config/
│   ├── env.ts                 # Đọc + validate cấu hình (Zod)
│   └── constants.ts           # Tên sheet/cột, marker trang Threads, URL – tập trung một chỗ
├── crawler/
│   ├── browser.ts             # Quản lý Chromium, context cô lập theo page, chặn tải ảnh khi duyệt
│   ├── page-crawler.ts        # Mở profile/permalink, cuộn, thu JSON, nhận diện tường đăng nhập
│   ├── post-extractor.ts      # Tìm & chuẩn hoá bài đăng từ JSON (thuần, có test)
│   ├── media-extractor.ts     # Chọn URL ảnh/video tốt nhất, phân loại media (thuần, có test)
│   ├── json-helpers.ts        # Truy cập JSON không kiểu một cách an toàn
│   └── crawler-manager.ts     # Điều phối: page → dedup → media → lưu batch → CONFIG/LOGS
├── services/
│   ├── google-auth.ts         # Service account / OAuth + giải thích lỗi Google
│   ├── google-sheets.service.ts
│   ├── google-drive.service.ts
│   ├── deduplication.service.ts
│   └── media-storage.service.ts
├── models/                    # post.model.ts, page.model.ts
├── utils/                     # logger.ts (pino, che secret), retry.ts (exponential backoff), url-normalizer.ts
├── scripts/                   # setup-google.ts, threads-login.ts, google-drive-oauth.ts
└── index.ts                   # Entry point + exit code
tests/                         # Vitest (71 test) + fixtures mô phỏng cấu trúc JSON thật
e2e/threads-live.spec.ts       # Playwright live check
```

**Vì sao đọc JSON thay vì DOM?** Threads gửi dữ liệu bài đăng dưới dạng JSON có cấu trúc (`code`, `taken_at`, `caption.text`, `image_versions2`, `video_versions`, `carousel_media`). Extractor tìm “object có dạng bài đăng” ở bất kỳ vị trí nào trong payload, nên lớp bọc thay đổi cũng không làm hỏng. Nếu Threads đổi tên trường, crawler báo `STRUCTURE_CHANGED` (trang vẫn có link bài nhưng không parse được). Khi đó chỉ cần sửa `post-extractor.ts` / `media-extractor.ts` và chạy `npm run test:live`.

**Độ bền:**
- Retry với exponential backoff và jitter cho Google API (429, 5xx, rate limit), điều hướng trang và tải media.
- Lưu theo batch 10 bài, nên nếu workflow bị gián đoạn thì phần đã lưu vẫn còn và lần sau chạy tiếp.
- Media đã có trên Drive (theo tên `image_001`, `video_002`…) không bao giờ bị tải lại.
- Mỗi page chạy trong browser context riêng; lỗi một page chỉ ghi vào LOGS của page đó.

---

## 8. Xử lý sự cố

| Lỗi | Cách xử lý |
|---|---|
| `Invalid configuration: …` | Thiếu hoặc sai biến môi trường. Thông báo liệt kê đúng biến bị lỗi |
| `… caller does not have permission` | Chưa chia sẻ Spreadsheet/thư mục cho email service account (Editor) |
| `… has not been used in project` | Chưa bật Sheets API / Drive API (Bước 5–6) |
| `Requested entity was not found` | Sai `GOOGLE_SPREADSHEET_ID` / `GOOGLE_DRIVE_FOLDER_ID` |
| `Drive folder … is in a personal "My Drive"` | Dùng Shared Drive hoặc `GOOGLE_DRIVE_AUTH_MODE=oauth` (Bước 10) |
| `invalid_grant` khi dùng OAuth | Refresh token hết hạn (app đang ở chế độ *Testing*: 7 ngày). Publish app rồi chạy lại `npm run auth:drive-oauth` |
| `Sheet "POSTS" has unexpected headers` | Header bị sửa. Khôi phục đúng tên cột, hoặc đổi tên sheet cũ để crawler tạo sheet mới |
| Trạng thái `LOGIN_WALL` | Bình thường khi không đăng nhập (xem [mục 2](#2-giới-hạn-đã-kiểm-chứng-quan-trọng)) |
| `LOGIN_REQUIRED` khi đã có `THREADS_AUTH_STATE` | Phiên hết hạn: chạy lại `npm run auth:threads` và cập nhật secret |
| `STRUCTURE_CHANGED` | Threads đổi định dạng dữ liệu: cập nhật extractor, chạy `npm run test:live` |
| `MEDIA_ERROR … HTTP 403` | URL CDN đã hết hạn. Lần chạy sau crawler mở lại bài để lấy URL mới |
