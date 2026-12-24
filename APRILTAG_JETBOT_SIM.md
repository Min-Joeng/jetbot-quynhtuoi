# Tài liệu kỹ thuật mô phỏng 3D AprilTag JetBot (CMU11-JETBOT, tiết 25–34)

Bám sát module `apriltag_jetbot.py` và chuỗi notebook: `setup_camera`, `camera_calibration`, `apriltag_perception`, `apriltag_navigation`, `apriltag_maze_challenge`.

---

## 1. Mô tả Scene (`1 unit = 1 mét`)

- **Hệ trục & tỷ lệ:** Không gian Three.js dùng chuẩn `1 unit = 1 m` (`X`: ngang, `Y`: cao, `Z`: dọc sàn).
- **Mặt bằng mê cung (`2.40 m × 2.40 m`):**
  - Sàn phẳng, tường bao đơn giản cao `0.25 m`, có vạch đỏ giới hạn hành lang an toàn.
  - Bot JetBot đặt tại tâm mê cung `(0, 0, 0)` hướng ban đầu `-Z`, bán kính va chạm ~`0.11 m`.
- **Vị trí 4 trạm AprilTag (`tag36h11`, cạnh `0.15 m`, tâm cao `0.10 m` so với sàn, khoảng cách giữa các tag ~`0.80 m`):**

| ID | Vai trò | Vị trí trên mặt bằng `(x, y, z)` (m) | Hướng quét mặc định |
|---:|---|---|---|
| `0` | Waypoint 1 (trên giữa) | `(0.00, 0.10, -0.80)` | `left` |
| `1` | Waypoint 2 (bên phải) | `(0.80, 0.10, 0.00)` | `right` |
| `2` | Waypoint 3 (dưới giữa) | `(0.00, 0.10, 0.80)` | `left` |
| `3` | Waypoint 4 – **Đích** (bên trái) | `(-0.80, 0.10, 0.00)` | `left` |

- **Vật cản & Tương tác chuột:**
  - 4 bảng AprilTag và các khối vật cản (hình hộp đơn giản) hỗ trợ **kéo/thả bằng chuột** trên mặt phẳng sàn `Y = 0`.
  - Vật cản có vật liệu chắn tia nhìn: che khuất tầm nhìn camera CSI và phản xạ tia LIDAR ảo.
- **Giao diện tối giản:**
  - Nền panel trong suốt (`rgba` mờ nhẹ, không trang trí thừa), chỉ hiển thị nút Run/Reset, trạng thái ngắn (`STATE / TAG ID / z / LIDAR`) và **nút Ẩn/Hiện panel**.

---

## 2. Cấu trúc thư mục & điểm chèn an toàn (KHÔNG sửa code cũ)

### Cây thư mục mục tiêu

```text
/
├── package.json                 # [CHÈN] thêm three, @types/three
├── index.html                   # [GIỮ NGUYÊN hoặc đồng bộ title]
├── vite.config.ts               # [GIỮ NGUYÊN]
├── tsconfig.json                # [GIỮ NGUYÊN]
└── src/
    ├── main.tsx                 # [GIỮ NGUYÊN]
    ├── index.css                # [GIỮ NGUYÊN]
    ├── App.tsx                  # [CHÈN] mount <JetBotAprilTagSim />
    └── sim/                     # [TẠO MỚI] toàn bộ module mô phỏng
        ├── apriltagConfig.ts    # Hằng số & tham số apriltag_jetbot.py
        ├── tag36h11Textures.ts  # Tạo texture tag36h11 ID 0–3 (0.15 m)
        ├── virtualSensors.ts    # Camera CSI 640×480 + raycast che khuất + LIDAR
        ├── jetbotController.ts  # State machine: scan_for_tag -> approach_tag
        ├── mazeScene.ts         # Khởi tạo Three.js scene, mê cung, drag-drop
        └── JetBotAprilTagSim.tsx# Canvas 3D + HUD tối giản có nút ẩn/hiện
```

### Đoạn mã / cấu hình cần chèn (chỉ phần mới)

**1) Chèn vào `/package.json` (mục `dependencies` / `devDependencies`):**
```json
// Chèn vào dependencies trong /package.json
"three": "^0.175.0"

// Chèn vào devDependencies trong /package.json
"@types/three": "^0.175.0"
```

**2) Chèn vào `/src/App.tsx` (thay thế placeholder rỗng ban đầu):**
```tsx
// Chèn vào /src/App.tsx
import JetBotAprilTagSim from './sim/JetBotAprilTagSim';

export default function App() {
  return <JetBotAprilTagSim />;
}
```

**3) Chèn vào `/src/sim/apriltagConfig.ts` (file mới — cấu hình chuẩn bài học):**
```ts
// Tạo mới: /src/sim/apriltagConfig.ts
export type ScanDir = 'left' | 'right';

export interface TagRule {
  id: 0 | 1 | 2 | 3;
  scanDir: ScanDir;
  desired_z_m: number;
  forward_speed: number;
  turn_speed_scan: number;
  approach_turn: number;
  center_margin: number;
  stop_tolerance: number;
}

export const TAG_RULES: Record<0 | 1 | 2 | 3, TagRule> = {
  0: { id: 0, scanDir: 'left',  desired_z_m: 0.40, forward_speed: 0.20, turn_speed_scan: 0.06, approach_turn: 0.04, center_margin: 0.10, stop_tolerance: 0.05 },
  1: { id: 1, scanDir: 'right', desired_z_m: 0.40, forward_speed: 0.20, turn_speed_scan: 0.06, approach_turn: 0.04, center_margin: 0.10, stop_tolerance: 0.05 },
  2: { id: 2, scanDir: 'left',  desired_z_m: 0.40, forward_speed: 0.20, turn_speed_scan: 0.06, approach_turn: 0.04, center_margin: 0.10, stop_tolerance: 0.05 },
  3: { id: 3, scanDir: 'left',  desired_z_m: 0.30, forward_speed: 0.15, turn_speed_scan: 0.06, approach_turn: 0.04, center_margin: 0.08, stop_tolerance: 0.04 },
};
```

---

## 3. Bảng tham số kỹ thuật (Camera, Tag, Navigation, Vật cản)

### 3.1. Camera CSI ảo & AprilTag (`setup_camera`, `camera_calibration`, `apriltag_perception`)

| Thành phần | Tham số | Giá trị chuẩn | Ràng buộc kỹ thuật |
|---|---|---:|---|
| Camera CSI | Độ phân giải | `640 × 480 px` | Render / chiếu tọa độ trên khung `640×480` |
| Camera CSI | Góc nhìn ngang (HFOV) | `~62°` (VFOV `~48°`) | Chỉ detect khi 4 góc tag nằm trong FOV |
| Camera CSI | Tiêu cự chuẩn (`fx, fy`) | `~530 px` | Dùng ước lượng `z = (fx * 0.15) / pixel_width` |
| Camera CSI | Kiểm tra che khuất | Raycast tâm + 4 góc tag | Nếu trúng tường/vật cản trước tag → `detected = false` |
| Camera CSI | Phân biệt đường/vật cản | Vùng ROI trung tâm trước bot | Phân biệt `CLEAR` vs `BLOCKED` |
| AprilTag | Họ & nguồn ảnh | `tag36h11` (`AprilRobotics/apriltag-imgs`) | 4 tag đúng ID `0, 1, 2, 3` |
| AprilTag | Cạnh thật | `0.15 m` | Sai số ước lượng `z ≤ 0.10 m` cho cả 4 tag |

### 3.2. Navigation (`apriltag_navigation`, `apriltag_maze_challenge`)

| Tham số | TAG 0 / 1 / 2 | TAG 3 (Đích) | Logic thực thi |
|---|---:|---:|---|
| Chuỗi mục tiêu | `0 → 1 → 2` | `3` (Dừng kết thúc) | Đúng thứ tự, không nhảy cóc |
| `turn_speed_scan` | `0.06` | `0.06` | Bước 1: `scan_for_tag` (0: `left`, 1: `right`, 2: `left`, 3: `left`) |
| `approach_turn` | `0.04` | `0.04` | Bước 2a: căn lệch ngang `|x_norm| <= center_margin` trước |
| `center_margin` | `0.10` | `0.08` | Ngưỡng chuẩn hóa lệch tâm ngang `[-1, 1]` |
| `forward_speed` | `0.20` | `0.15` | Bước 2b: tiến/lùi về `desired_z_m` |
| `desired_z_m` | `0.40 m` | `0.30 m` | Khoảng cách dừng mục tiêu |
| `stop_tolerance` | `0.05 m` | `0.04 m` | `|z_est - desired_z_m| <= stop_tolerance` → sang trạm kế |
| Mất dấu tag | Chuyển ngay về `scan_for_tag` | Chuyển ngay về `scan_for_tag` | Hỗ trợ kéo/thả tag giữa chừng (`re-scan + approach`) |

### 3.3. Vật cản & LIDAR ảo

| Tham số | Giá trị chuẩn | Ràng buộc đạt |
|---|---:|---|
| Góc quét LIDAR trước | Quét quạt phía trước `[-25°, +25°]` | Lấy khoảng cách nhỏ nhất `min_range` |
| Tầm phát hiện chuẩn | `0.40 m` | Sai số đo `≤ 0.10 m` |
| Ngưỡng dừng khẩn | `≤ 0.50 m` | Bot dừng ngay lập tức, không đâm vật cản |
| Vạch giới hạn đỏ | Kiểm tra biên sàn/hành lang | Không vượt vạch đỏ trong suốt hành trình |

---

## 4. Cách kiểm tra 3 case bắt buộc (≥ 3 lần chạy thành công)

### Checklist thực nghiệm

- [ ] **Case 1 — Chạy đủ chuỗi `0 → 1 → 2 → 3`:**
  1. Đặt bot tại tâm `(0, 0, 0)`, không có vật cản chắn giữa bot và các tag.
  2. Bấm Run → quan sát đúng trình tự: `scan left` thấy ID `0` → dừng tại `~0.40 m` → `scan right` thấy ID `1` → dừng `~0.40 m` → `scan left` thấy ID `2` → dừng `~0.40 m` → `scan left` thấy ID `3` → dừng `~0.30 m`.
  3. **Đạt khi:** Hoàn thành đủ 4 tag, sai số `|z_real - desired_z_m| ≤ 0.10 m`, không chạm tường, không vượt vạch đỏ.

- [ ] **Case 2 — Kéo bảng AprilTag giữa chừng (`re-scan + approach`):**
  1. Khi bot đang ở pha `approach_tag` hướng về một tag (ví dụ ID `1`), dùng chuột kéo bảng ID `1` ra khỏi FOV hiện tại (sang góc khác trên sàn).
  2. **Đạt khi:** Camera mất dấu tag → bot tự chuyển về `scan_for_tag`, xoay tìm lại đúng ID `1` ở vị trí mới, căn giữa và tiếp cận dừng đúng `0.40 m ± 0.05 m`, rồi tiếp tục sang ID `2 → 3`.

- [ ] **Case 3 — Đặt vật cản trước tag (che tầm nhìn & kiểm tra LIDAR):**
  1. Kéo một khối vật cản đặt chắn giữa bot và tag mục tiêu (sao cho khoảng cách tới bot `≤ 0.50 m` và che khuất bảng tag).
  2. **Đạt khi:**
     - Camera báo bị che (`tag detected = false`) và phân biệt đường bị chắn (`BLOCKED`).
     - LIDAR báo khoảng cách vật cản ở `~0.40 m` (sai số `≤ 0.10 m`).
     - Bot dừng hẳn trước vật cản (`distance ≤ 0.50 m`), không đâm xuyên; khi kéo vật cản ra khỏi đường, bot tiếp tục xử lý đúng về đích.

### Bảng ghi kết quả chạy thử (tối thiểu 3 lần)

| Lần chạy | Case kiểm tra | Thời gian hoàn thành (s) | Sai số dừng `z` lớn nhất (m) | Trạng thái (`PASS / FAIL`) |
|---:|---|---:|---:|---|
| 1 | Case 1 (chuỗi `0→1→2→3`) | `...` | `≤ 0.10` | `...` |
| 2 | Case 2 (kéo tag giữa chừng) | `...` | `≤ 0.10` | `...` |
| 3 | Case 3 (vật cản `≤ 0.50 m` + che FOV) | `...` | `≤ 0.10` | `...` |

---

## 5. Gợi ý tune tham số nếu bot lệch

| Hiện tượng | Nguyên nhân thường gặp | Tham số cần chỉnh & hướng chỉnh |
|---|---|---|
| Bot xoay lố qua tag khi scan | `turn_speed_scan` quá nhanh hoặc bước `dt` render lớn | Giảm nhẹ `turn_speed_scan` (`0.06 → 0.045`) hoặc chuẩn hóa tốc độ theo `dt` cố định |
| Bot lắc ngang liên tục (oscillation) khi tiến | `center_margin` quá hẹp hoặc `approach_turn` quá gắt | Tăng `center_margin` (`0.10 → 0.12`) hoặc giảm `approach_turn` (`0.04 → 0.03`) |
| Bot dừng quá xa hoặc quá gần (`|z_err| > 0.10 m`) | Sai lệch tiêu cự `fx` hoặc `stop_tolerance` quá lớn | Hiệu chỉnh `fx` theo `camera_calibration`; giữ `stop_tolerance` ở `0.04–0.05 m` |
| Bot đâm vào tag 3 (đích) | `forward_speed` lớn hơn quán tính dừng ở `0.30 m` | Giảm `forward_speed` của Tag 3 (`0.15 → 0.12`) hoặc giảm nhẹ `stop_tolerance` |
| Bot dừng quá trễ trước vật cản (`< 0.35 m`) | Khoảng dừng LIDAR đặt thấp hoặc độ trễ cập nhật | Đặt ngưỡng dừng LIDAR cứng tại `0.50 m`, kiểm tra LIDAR trước khi xuất lệnh `forward` |
| Kéo tag sang chỗ mới nhưng bot không tự tìm lại | Không reset trạng thái khi `detected === false` | Thêm điều kiện: nếu mất tag liên tục `> 3` frame khi đang `approach_tag` → chuyển ngay về `scan_for_tag` |
