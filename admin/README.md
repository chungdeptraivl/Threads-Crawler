# Threads Studio – Web quản trị bài đăng

Web quản trị (Next.js 16) đọc dữ liệu crawler đã lưu trong Google Sheets/Drive, cho phép:

- Xem toàn bộ bài đăng kèm ảnh/video (lấy trực tiếp từ Google Drive, không cần công khai file).
- Lọc theo shop, loại media, trạng thái, danh mục; tìm kiếm; sắp xếp theo điểm AI.
- **AI (Google Gemini)** xem ảnh + caption để: phân loại danh mục, đặt tên sản phẩm, gắn nhãn, xác định khách hàng mục tiêu,
  điểm bán hàng, giá, chấm điểm tiềm năng, gợi ý giờ đăng, mẹo tiếp cận người mua và **viết lại caption chuẩn Threads**.
- Copy caption, tải ảnh/video.
- **Đăng lên Threads bằng một nút** (Threads API chính thức của Meta): chọn ảnh/video (tối đa 20), sửa caption, chọn chủ đề.

## Dữ liệu

| Sheet | Ai ghi | Nội dung |
|---|---|---|
| POSTS, CONFIG, LOGS | crawler | như README gốc |
| CONTENT | web quản trị | kết quả AI, caption đã sửa, trạng thái đăng bài (1 dòng / POST_ID) |
| SETTINGS | web quản trị | kết nối Threads (token, username, hạn dùng) |

CONTENT và SETTINGS được tạo tự động lần đầu mở web.

## Quản lý sản phẩm

- **Thêm:** nút *Thêm sản phẩm* (ảnh lưu ở Drive `ThreadsCrawler/tu-them`, dòng mới trong `POSTS` có `PAGE_USERNAME = tu-them`).
- **Sửa:** mở sản phẩm → thẻ *Thông tin sản phẩm* (tên, giá, danh mục, nhãn) và caption.
- **Xóa / khôi phục:** từng sản phẩm hoặc *Chọn nhiều*. Xóa chỉ ghi `CONTENT.DELETED_AT`; dòng trong `POSTS` và ảnh trên Drive được giữ lại.
  Đừng xóa tay dòng trong `POSTS`: crawler sẽ coi đó là bài mới và cào lại.

## Biến môi trường

| Biến | Bắt buộc | Mô tả |
|---|---|---|
| `ADMIN_PASSWORD` | ✔ | Mật khẩu đăng nhập web (≥ 8 ký tự) |
| `SESSION_SECRET` | ✔ | Chuỗi ngẫu nhiên ≥ 32 ký tự (ký phiên đăng nhập và link media tạm thời) |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | ✔ | Nội dung JSON key service account (giống crawler) |
| `GOOGLE_SPREADSHEET_ID` | ✔ | ID Google Sheet |
| `GOOGLE_OAUTH_CLIENT_ID` / `_SECRET` / `_REFRESH_TOKEN` | ✔ | Quyền Drive (giống crawler, chế độ oauth) |
| `GEMINI_API_KEY` | AI | Khoá Gemini API |
| `GEMINI_MODEL` / `GEMINI_FALLBACK_MODEL` | | Mặc định `gemini-3.5-flash` / `gemini-3.5-flash-lite` |
| `THREADS_APP_ID` / `THREADS_APP_SECRET` | Đăng bài | Threads App ID/Secret của ứng dụng Meta |
| `CRON_SECRET` | | Bảo vệ cron gia hạn token Threads hằng ngày (Vercel Cron) |

## Chạy trên máy

```bash
cd admin
npm install
# tạo .env.local với các biến ở trên (GOOGLE_SERVICE_ACCOUNT_JSON có thể là đường dẫn ../.auth/service-account.json)
npm run build && npm start   # http://localhost:3000
```

Đăng bài chỉ hoạt động trên bản deploy công khai (Threads phải tải được ảnh/video từ web).

## Deploy lên Vercel

1. Import repo trên Vercel, **Root Directory = `admin`**.
2. Thêm các biến môi trường ở trên (Production).
3. Deploy. `vercel.json` đăng ký cron gia hạn token Threads lúc 03:00 UTC hằng ngày.

## Kết nối Threads API (đăng bài)

1. Vào https://developers.facebook.com/apps → **Create app** → chọn use case **Access the Threads API**.
2. Trong app: **Use cases → Access the Threads API → Customize**:
   - **Permissions**: bật `threads_basic`, `threads_content_publish`.
   - **Settings**: dán *Redirect Callback URL* hiển thị ở trang **Kết nối** của web (dạng `https://<domain>/api/threads/callback`)
     vào cả 3 ô (Redirect, Uninstall, Delete callback URL). Copy **Threads App ID** và **Threads App Secret**.
3. **App roles → Roles → Add People → Threads Tester** → nhập username Threads của bạn.
4. Mở Threads (app/web) → **Settings → Account → Website permissions → Invites** → chấp nhận lời mời.
5. Đặt `THREADS_APP_ID`, `THREADS_APP_SECRET` trên Vercel → Redeploy.
6. Mở web → **Kết nối → Kết nối tài khoản Threads** → cho phép.

App ở chế độ Development vẫn đăng được cho tài khoản Threads Tester (chính bạn) – không cần App Review.

## Cách đăng bài hoạt động

1. Web tạo link tạm thời có chữ ký (hết hạn sau 3 giờ) cho từng ảnh/video trên Drive: `/m/<id>/<hạn>/<chữ ký>/image.jpg`.
2. Gọi Threads API tạo *container* (1 media → IMAGE/VIDEO, nhiều media → CAROUSEL, không media → TEXT).
3. Trình duyệt hỏi trạng thái mỗi 5 giây; khi Threads xử lý xong (video có thể vài phút) web gọi `threads_publish`
   và lưu link bài vào sheet CONTENT. Đóng trang giữa chừng không sao: mở lại sẽ tiếp tục.

Giới hạn của Threads: caption ≤ 500 ký tự, tối đa 20 ảnh/video, video ≤ 5 phút / 1 GB, 250 bài / 24 giờ.

## Theme và lịch đăng theo ngày lễ

- Danh sách ngày lễ, màu sắc, câu chữ: `src/lib/holidays.ts` (Tết và Trung thu tự tính theo âm lịch Việt Nam).
- Trang shop tự đổi theme trong 10 ngày trước và sau lễ; hai lễ gần nhau thì lấy lễ gần ngày hiện tại nhất. Sản phẩm hợp lễ được đưa lên đầu.
- Tự động đăng ưu tiên sản phẩm hợp lễ trong 10 ngày trước lễ và đúng ngày lễ. Sản phẩm dành cho lễ còn cách 11-45 ngày được để lại sau cùng.
- Sản phẩm hợp lễ nào là theo nhóm Tin nổi bật (AI phân loại, sửa được ở trang sản phẩm).
- Xem trước theme ngày khác trên máy: chạy với biến môi trường `SHOP_TODAY=2027-02-02`. Không đặt biến này trên Vercel.

## Thống kê tương tác

- Sau mỗi lần cào (2 tiếng), crawler mở từng trang bài công khai trên Threads và ghi lượt xem, thích, bình luận, đăng lại, trích dẫn, chia sẻ vào tab `METRICS` (chỉ thêm dòng, không sửa). Bài dưới 3 ngày đo mỗi lần, dưới 30 ngày đo mỗi ngày, cũ hơn đo mỗi tuần.
- Bài của bạn trên Instagram được đo bởi `/api/cron/metrics` (workflow cào gọi sau khi xong).
- Gợi ý cho từng bài và cả trang tính bằng quy tắc trong `src/lib/metrics.ts`, không dùng AI.
- Lượt vào trang cá nhân cần quyền `threads_manage_insights`: Meta Developers → app → Use cases → Access the Threads API → thêm quyền này, rồi vào Thống kê → **Cấp quyền thống kê**. Threads không cho xem lượt vào trang của người khác.
- Lượt xem bài trên Instagram cần quyền `instagram_manage_insights` trong cấu hình Facebook Login for Business, rồi kết nối lại Instagram.
