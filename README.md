# Ảnh và tệp sang PDF

Ứng dụng web cài được trên iPhone (PWA). Không có máy chủ: mọi xử lý chạy trên điện thoại.

## Đưa lên mạng rồi cài

1. Đưa cả thư mục này lên một nơi lưu trang tĩnh có HTTPS (GitHub Pages, Netlify, Cloudflare Pages).
2. Trên iPhone, mở địa chỉ đó bằng Safari, bấm Chia sẻ, chọn "Thêm vào MH chính".

Sau lần mở đầu tiên, ứng dụng chạy được khi không có mạng. Mỗi lần sửa mã, đổi số phiên bản `V` trong `sw.js`.

## Các tệp chính

- `app.js`: giao diện, chụp, cắt, nắn, làm rõ ảnh, ghép PDF
- `scan.js`: tự nhận mép tờ giấy, làm phẳng giấy cong, xóa nền, làm rõ chữ
- `render.js`: chuyển Word (.docx), Excel (.xlsx), TXT sang PDF
- `lib/`: pdf-lib, fontkit, docx-preview, JSZip, ExcelJS, SSF
- `fonts/`: Be Vietnam Pro (giao diện), Liberation Serif (tương đương Times New Roman, dùng trong PDF)

## Giới hạn

Khung chữ, hình vẽ trong Word và biểu đồ trong Excel có thể không hiện. Không mở được .doc, .xls đời cũ và PDF có mật khẩu.
