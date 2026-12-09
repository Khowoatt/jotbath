# จดบาท (Jotbath)

แอปจดรายรับรายจ่ายแบบ PWA ภาษาไทย ติดตั้งบนหน้าจอโฮมของ iPhone/Android ได้ ข้อมูลทั้งหมดเก็บใน Google Drive ของผู้ใช้เอง ไม่มีเซิร์ฟเวอร์ฐานข้อมูลของเรา และใช้บริการฟรีทั้งหมด

เปิดใช้งาน: https://khowoatt.github.io/jotbath/

## ภาพรวมระบบ

```mermaid
flowchart TD
  GH[GitHub Pages<br/>โฮสต์ไฟล์ static] --> PWA[แอปจดบาท PWA<br/>index.html, sw.js, cloud.js]
  PWA --> OA[Google OAuth<br/>login ด้วย Gmail]
  PWA --> DR[Google Drive appData<br/>jotbath.json]
  PWA --> WK[Cloudflare Worker<br/>jotbath-push]
  CR[Cron Trigger<br/>ทุกชั่วโมง] --> WK
  WK --> KV[(KV: SUBS<br/>subscription + เวลาเตือน)]
  WK --> AP[Apple Push APNs]
  AP --> PWA
```

| ส่วน | บริการ | หน้าที่ | ค่าใช้จ่าย |
|---|---|---|---|
| โฮสต์แอป | GitHub Pages | เสิร์ฟไฟล์ static | ฟรี |
| Login | Google OAuth (token flow) | ยืนยันตัวตนด้วย Gmail | ฟรี |
| เก็บข้อมูล | Google Drive appDataFolder | เก็บไฟล์ `jotbath.json` ของผู้ใช้ | ฟรี (ใช้โควตา Drive ของผู้ใช้) |
| แจ้งเตือน | Cloudflare Worker + KV + Cron | ส่ง Web Push ตามเวลา | ฟรี (free tier) |
| ตัวกลาง Push | Apple Push (APNs) | ส่งต่อแจ้งเตือนถึง iPhone | ฟรี |

## โครงสร้างไฟล์ใน repo

| ไฟล์ | หน้าที่ |
|---|---|
| `index.html` | ตัวแอปทั้งหมด (UI, ตรรกะ, เมนูทุกหน้า) |
| `cloud.js` | Login Google, อ่านเขียน Drive, สมัคร/ยกเลิก Web Push |
| `sw.js` | Service Worker: cache ไฟล์ให้ใช้ออฟไลน์ และรับ push แสดงแจ้งเตือน |
| `config.js` | ค่าตั้ง 3 ค่า: `GOOGLE_CLIENT_ID`, `PUSH_API`, `VAPID_PUBLIC_KEY` |
| `manifest.webmanifest` | ข้อมูลติดตั้งแอป ชื่อ ไอคอน สี |
| `icons/` | ไอคอนแอป 192, 512 และ maskable |

โค้ด Worker (`worker.js`) อยู่ใน Cloudflare ไม่ได้อยู่ใน repo นี้

## การ login และ sync ข้อมูล

```mermaid
sequenceDiagram
  participant A as แอป PWA
  participant G as Google Accounts
  participant D as Drive API
  participant L as localStorage
  A->>G: ส่งไปหน้า login (scope drive.appdata)
  G-->>A: กลับมาพร้อม access_token ใน URL
  A->>D: ดึง userinfo และค้นไฟล์ jotbath.json
  D-->>A: ส่งข้อมูลกลับ (ว่างถ้าใช้ครั้งแรก)
  A->>L: เก็บ cache ต่อบัญชี
  Note over A,D: ทุกครั้งที่จดข้อมูล แอปเขียนทับ jotbath.json ผ่าน queue
```

- ใช้ OAuth แบบ implicit (token flow) ด้วย redirect ใช้ได้ทั้งเบราว์เซอร์และ PWA บน iPhone
- scope: `openid email profile https://www.googleapis.com/auth/drive.appdata` เป็น scope ที่ไม่ sensitive จึงไม่ต้องส่งให้ Google verify
- access token อายุประมาณ 1 ชั่วโมง ถ้าหมด (HTTP 401) แอปจะ login ใหม่แบบเงียบ (`prompt=none`)
- ข้อมูลเก็บใน `appDataFolder` จึง**ไม่เห็นในหน้า My Drive ปกติ** ดูขนาดได้ที่ Drive > การตั้งค่า > จัดการแอป
- ออกจากระบบจะ revoke token และล้าง cache ในเครื่อง
## โครงสร้างข้อมูล `jotbath.json`

ไฟล์เดียวเก็บสถานะทั้งหมดของแอปเป็น JSON ฟิลด์หลัก:

| ฟิลด์ | ความหมาย |
|---|---|
| `tx` | รายการรายรับรายจ่าย (แต่ละรายการมี `id`, `date`, `type` = `in`/`out`, หมวด, `status`) |
| `wal` | กระเป๋า/บัญชี |
| `cust` | หมวดย่อยที่ผู้ใช้สร้างเอง |
| `loans` | รายการหนี้/ให้ยืม |
| `bills` | บิลประจำเดือน |
| `paid` | สถานะการจ่ายบิลแต่ละรอบ |
| `budget`, `bMon`, `bMode` | งบประมาณรวม งบเฉพาะรายเดือน และโหมดงบ (`same` = เท่ากันทุกเดือน, `month` = กำหนดรายเดือน) |
| `gb`, `gbOn` | งบรายหมวด และสวิตช์เปิดใช้งบรายหมวด |
| `sd` | วันตัดรอบเดือน |
| `uh` | วันหยุดที่ผู้ใช้เพิ่มเอง (รูปแบบ `YYYY-MM-DD`) |
| `holOn`, `wkOn` | เปิด/ปิดการเลื่อนตามวันหยุดนักขัตฤกษ์ และวันเสาร์อาทิตย์ |
| `theme`, `accent` | ธีมและสีหลัก |
| `nid`, `lid`, `bid` | ตัวนับ id ถัดไปของรายการ หนี้ และบิล |
| `_at` | เวลาที่แก้ล่าสุด |

ข้อมูลแต่ละบัญชีมี cache ใน localStorage ชื่อ `jb:data:<อีเมล>` โหมดทดลองใช้ `jb:data:demo`

## ระบบแจ้งเตือน (Web Push)

```mermaid
sequenceDiagram
  participant A as แอป PWA
  participant W as Cloudflare Worker
  participant K as KV SUBS
  participant P as Apple Push
  A->>W: POST /subscribe (subscription, วันที่ต้องเตือน, ล่วงหน้า, ชั่วโมง)
  W->>K: put s:hash-ของ-endpoint
  Note over W: Cron ทุกชั่วโมง เทียบเวลาไทย
  W->>K: list prefix s:
  W->>W: ชั่วโมงตรงและถึงวันเตือนหรือไม่
  W->>P: ส่ง Push (เข้ารหัส aes128gcm + VAPID)
  P-->>A: ส่งต่อถึงเครื่อง sw.js แสดงแจ้งเตือน
  W->>K: ถ้าตอบ 404 หรือ 410 ให้ลบ subscription
```

### API ของ Worker

| Endpoint | หน้าที่ |
|---|---|
| `GET /` | เช็กสถานะ ตอบ `{"ok":true,"app":"jotbath-push"}` |
| `POST /subscribe` | บันทึก subscription พร้อม `days` (วันที่ 1-31), `lead` (เตือนล่วงหน้า 0, 1 หรือ 3 วัน), `hour` (0-23 เวลาไทย) |
| `POST /unsubscribe` | ลบ subscription ตาม `endpoint` |
| `POST /test` | ส่ง push ทดสอบหา endpoint นั้น |

- CORS จำกัดเฉพาะ origin ที่ตั้งใน `ALLOWED_ORIGIN` (`https://khowoatt.github.io`)
- วันที่ 29-31 ในเดือนที่ไม่มีวันนั้น จะเตือนวันสุดท้ายของเดือน
- Worker เก็บเฉพาะ subscription และเวลาเตือน **ไม่มีข้อมูลการเงินผ่าน Worker เลย**
- ตัวแปรของ Worker: `ALLOWED_ORIGIN`, `VAPID_SUBJECT`, `VAPID_PUBLIC_KEY` (variable) และ `VAPID_PRIVATE_KEY` (Secret) พร้อม KV binding ชื่อ `SUBS` และ cron `0 * * * *`

### ข้อจำกัดบน iOS

Web Push บน iPhone ต้องใช้ iOS 16.4 ขึ้นไป และต้อง "เพิ่มไปยังหน้าจอโฮม" แล้วเปิดแอปจากไอคอนนั้นก่อนจึงขออนุญาตแจ้งเตือนได้

## ความปลอดภัยและความเป็นส่วนตัว

- ข้อมูลการเงินอยู่ใน Drive ของผู้ใช้เท่านั้น แอปเห็นได้เฉพาะไฟล์ของตัวเอง (appData)
- VAPID private key เก็บเป็น Secret ใน Cloudflare ไม่อยู่ใน repo
- Google Cloud อยู่ในโหมด Testing: เฉพาะ Gmail ที่เพิ่มเป็น test user (สูงสุด 100 คน) เท่านั้นที่ login ได้ ถ้าจะเปิดสาธารณะต้องส่งให้ Google verify แอป

## การดูแลรายปี

| งาน | ความถี่ |
|---|---|
| เพิ่มวันหยุดราชการที่เปลี่ยนวัน (วันพระใหญ่ วันชดเชย วันหยุดพิเศษ) ใน `index.html` ตัวแปร `BH` | ปีละครั้งหลังรัฐประกาศ ตอนนี้มีข้อมูลปี 2569-2570 |
| ตรวจเกณฑ์ภาษีและเพดานค่าลดหย่อน (ฝังอยู่ในโค้ด) | ต้นปีทุกปี |
| ตัวเลือกปีในหน้าสรุปและกราฟ | เพิ่มเองอัตโนมัติ |
| วันหยุดประจำที่ตรงวันเดิมทุกปี (ปีใหม่ สงกรานต์ วันแม่ วันพ่อ ฯลฯ) | แสดงเองอัตโนมัติ |

ผู้ใช้เพิ่มวันหยุดของตัวเองได้ที่ ตั้งค่า > วันหยุดที่เพิ่มเอง (ผูกกับวันที่เต็ม ไม่วนซ้ำทุกปี)

## การตั้งค่าตั้งแต่ต้น (สรุป)

1. อัปโหลดไฟล์ใน repo ขึ้น GitHub แล้วเปิด Pages (branch `main`, root)
2. Google Cloud: สร้างโปรเจกต์, ตั้ง Google Auth Platform แบบ External (Testing), เพิ่ม scope `drive.appdata`, สร้าง OAuth Client แบบ Web โดยใส่ JavaScript origin `https://khowoatt.github.io` และ redirect URI `https://khowoatt.github.io/jotbath/` เพิ่ม Gmail ของผู้ใช้เป็น test user
3. Cloudflare: สร้าง Worker `jotbath-push`, ผูก KV ชื่อ `SUBS`, ใส่ตัวแปรและ Secret ตามด้านบน, เพิ่ม cron `0 * * * *`
4. ใส่ค่า 3 ค่าใน `config.js` (`GOOGLE_CLIENT_ID`, `PUSH_API`, `VAPID_PUBLIC_KEY`) แล้ว commit
5. บน iPhone เปิดลิงก์ด้วย Safari แล้วเพิ่มไปยังหน้าจอโฮม
