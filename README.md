# 🥐 Sổ Tay Bếp & Quầy Bar (Kitchen & Bar Recipe Book)

Ứng dụng web tĩnh (HTML/CSS/JS) lưu trữ công thức làm bánh, pha chế và quản lý tồn kho nguyên liệu tại nhà. Toàn bộ dữ liệu và hình ảnh được lưu trực tiếp trên GitHub Repository thông qua **GitHub REST API** mà không cần backend hay database riêng.

## ✨ Tính năng chính

- **Quản lý công thức (CRUD):** Thêm, xem, sửa, xóa công thức làm bánh và pha chế; hỗ trợ tìm kiếm theo tên món hoặc nguyên liệu.
- **Thư viện ảnh & Video:** Hỗ trợ upload tối đa 20 ảnh/món (tự động resize tối đa 1000px và nén JPEG trên trình duyệt trước khi đẩy lên GitHub) và tự động nhúng video YouTube.
- **Quản lý kho nguyên liệu:** Theo dõi số lượng nguyên liệu còn lại trong nhà, cảnh báo đỏ khi chạm ngưỡng tối thiểu.
- **Liên kết Kho & Công thức:** Tự động kiểm tra món nào đang đủ nguyên liệu để làm và hỗ trợ trừ thẳng nguyên liệu khỏi kho sau khi nấu xong.
- **Phân quyền xem & quản trị:** Ai truy cập link `github.io` cũng có thể xem công thức; chỉ thiết bị đã nhập GitHub Token mới có quyền thêm/xóa/sửa.

## 🗂️ Cấu trúc thư mục

```text
kitchen-book/
├── index.html          # Giao diện chính (Tailwind CSS + FontAwesome)
├── data.json           # Lưu trữ toàn bộ công thức & tồn kho nguyên liệu
├── README.md           # Tài liệu hướng dẫn
├── js/
│   ├── github-api.js   # Giao tiếp GitHub REST API, xử lý UTF-8 Base64 & nén ảnh
│   └── app.js          # Logic hiển thị, lọc món, đối chiếu và trừ kho
└── images/             # Thư mục chứa ảnh thành phẩm (tự động tạo khi upload)
```
