# จดบาท (Jotbath)

แอปจดรายรับรายจ่ายแบบ PWA ภาษาไทย ติดตั้งบนหน้าจอโฮมของ iPhone/Android ได้ ข้อมูลเก็บใน Google Drive ของผู้ใช้เอง ไม่มีฐานข้อมูลฝั่งเซิร์ฟเวอร์ และใช้บริการฟรีทั้งหมด

เปิดใช้งาน: https://khowoatt.github.io/jotbath/ (ลองโหมดทดลองได้โดยไม่ต้อง login)

เวอร์ชันปัจจุบัน: **1.2.0** (9 ธ.ค. 2569) · ดูประวัติการเปลี่ยนแปลงใน [CHANGELOG.md](CHANGELOG.md)

## สถาปัตยกรรม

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

- ไม่มี backend ของเราเอง: ข้อมูลการเงินอยู่ใน Drive ของผู้ใช้ ส่วน Worker มีไว้ส่ง Web Push อย่างเดียว
- แอปเป็นไฟล์ static ล้วน ไม่มี build step แก้ไฟล์แล้ว commit ก็ deploy ได้เลย

## ไฟล์ใน repo

| ไฟล์ | หน้าที่ |
|---|---|
| `index.html` | ตัวแอปทั้งหมดในไฟล์เดียว (CSS, UI, ตรรกะ) ประมาณ 1,300 บรรทัด |
| `cloud.js` | Login Google, อ่านเขียน Drive, sync, สมัคร/ยกเลิก Web Push |
| `sw.js` | Service Worker: cache แบบ network-first และรับ push แสดงแจ้งเตือน |
| `config.js` | ค่าตั้ง: `GOOGLE_CLIENT_ID`, `PUSH_API`, `VAPID_PUBLIC_KEY` |
| `manifest.webmanifest`, `icons/` | ข้อมูลติดตั้งแอปและไอคอน |
| `worker/worker.js` | โค้ด Cloudflare Worker (API สมัครรับแจ้งเตือน + cron ส่ง push) |
| `worker/wrangler.toml` | ตัวอย่างค่า deploy ด้วย wrangler (ไม่ใช้ก็ได้ ถ้า deploy ผ่านหน้าเว็บ Cloudflare) |
| `worker/gen-vapid.mjs` | สคริปต์สร้างคู่กุญแจ VAPID ด้วย `node gen-vapid.mjs` |
| `CHANGELOG.md` | ประวัติเวอร์ชันและสิ่งที่เปลี่ยน |

## เริ่มพัฒนา

**รันในเครื่อง** (ไม่ต้องติดตั้งอะไรเพิ่ม):

```
python3 -m http.server 8080
```

เปิด `http://localhost:8080` แล้วกด "ลองใช้ด้วยข้อมูลตัวอย่าง" จะเข้าโหมด demo ที่ใช้ข้อมูลตัวอย่างใน localStorage ไม่ต้อง login และไม่แตะ Drive

**ทดสอบ login และ sync ในเครื่อง** ต้องเพิ่ม `http://localhost:8080` ใน JavaScript origins และ `http://localhost:8080/` ใน redirect URIs ของ OAuth Client ใน Google Cloud แล้วใช้ Gmail ที่เป็น test user

**ตั้งระบบของตัวเองทั้งชุด** (ถ้า fork ไปทำต่อ):

1. เปิด GitHub Pages (branch `main`, root)
2. Google Cloud: Google Auth Platform แบบ External (Testing), scope `drive.appdata`, OAuth Client แบบ Web ใส่ origin และ redirect URI ของ Pages, เพิ่ม Gmail เป็น test user
3. Cloudflare: สร้าง Worker จาก `worker/worker.js`, ผูก KV ชื่อ `SUBS`, ตั้ง cron `0 * * * *`
4. สร้างกุญแจด้วย `node worker/gen-vapid.mjs` ใส่ public key ใน `config.js` และ Worker ใส่ private key เป็น Secret ใน Worker เท่านั้น ห้าม commit
5. ใส่ค่าใน `config.js` แล้ว commit

ตัวแปรของ Worker: `ALLOWED_ORIGIN` (เช่น `https://khowoatt.github.io`), `VAPID_SUBJECT` (`mailto:...`), `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (Secret)

## โครงโค้ดใน `index.html`

| ส่วน | อธิบาย |
|---|---|
| `S` | สถานะข้อมูลทั้งหมดของผู้ใช้ (ตรงกับ `jotbath.json`) ผ่าน `norm()` เติมค่าเริ่มต้นให้ข้อมูลเก่า |
| `V` | สถานะหน้าจอชั่วคราว เช่น แท็บที่เปิดอยู่ เดือนที่เลือก ไม่ถูกบันทึก |
| `MODE` | `boot`, `login`, `user` หรือ `demo` |
| `render()` | วาดหน้าจอใหม่ทั้งหมดด้วย string template เลือก view ตาม `V.tab` |
| `vHome`, `vTx`, `vSummary`, `vBudget`, `vLoans`, `vYear`, `vTax`, `vData`, `vSettings` ฯลฯ | ฟังก์ชัน view แต่ละหน้า คืนค่าเป็น HTML string |
| การจัดการ event | ผูกที่ `document` ครั้งเดียว (event delegation) ปุ่มใช้ `data-a="ชื่อ action"` และ `data-v` เป็นค่า แล้วแยกใน handler กลาง |
| `save()` | เรียกหลังแก้ข้อมูล: เปรียบเทียบกับสถานะล่าสุด ตั้ง `_at` แล้วส่งเข้า `Cloud.queue()` |
| `cycle(sd, off)` | คำนวณรอบเดือนจากวันตัดรอบ `sd` ใช้ทั้งหน้าจอและสรุป |
| `BH`, `THHOL`, `bhName()` | ตารางวันหยุด (ดูหัวข้อดูแลรายปี) |
| `pushDue()`, `dueDays()` | หาบิลและหนี้ที่ใกล้ครบกำหนด ส่งวันที่ไปให้ Worker และเก็บรายการล่าสุดใน IndexedDB ให้ `sw.js` ใช้ |

รายงานและสำรองข้อมูลมีหน้า `vData` (CSV) และ `vReport` (พิมพ์เป็น PDF ผ่าน `window.print()`) ส่วน `vTax` คำนวณภาษีเงินได้โดยประมาณ
## Login และ sync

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

- OAuth แบบ implicit (token flow) ด้วย redirect ใช้ได้ทั้งเบราว์เซอร์และ PWA บน iPhone scope คือ `openid email profile https://www.googleapis.com/auth/drive.appdata` (ไม่ sensitive จึงไม่ต้องส่ง Google verify)
- access token อายุประมาณ 1 ชั่วโมง เมื่อหมด (HTTP 401) แอป login ใหม่แบบเงียบ (`prompt=none`)
- ไฟล์อยู่ใน `appDataFolder` จึงไม่เห็นในหน้า My Drive ดูขนาดได้ที่ Drive > การตั้งค่า > จัดการแอป
- การเขียนใช้ debounce 1.5 วินาที (`Cloud.queue`) ข้อมูลจะติดธง `_dirty` ตั้งแต่แก้ไขจนกว่าอัปโหลดสำเร็จ ถ้าค้างอยู่จะลองส่งใหม่เมื่อกลับมาเปิดแอป
- **กติกาแก้ขัดแย้ง** (`Cloud.pull`): ชุดที่ `_at` ใหม่กว่าชนะ ถ้าเครื่องมีข้อมูลที่ยังไม่ได้ส่ง (`_dirty`) แต่ Drive ใหม่กว่า จะใช้ข้อมูล Drive และเก็บสำเนาข้อมูลในเครื่องไว้ที่ localStorage คีย์ `jb:data:<อีเมล>:conflict`
- เปิดแอปข้ามวันจะรีโหลดอัตโนมัติ เพื่อให้ "วันนี้" ถูกต้อง
- ออกจากระบบจะ revoke token และล้าง cache

## โครงสร้างข้อมูล `jotbath.json`

| ฟิลด์ | ความหมาย |
|---|---|
| `tx` | รายการรายรับรายจ่าย (`id`, `date`, `type` = `in`/`out`, หมวด, `status`) |
| `wal` | กระเป๋า/บัญชี |
| `cust` | หมวดย่อยที่ผู้ใช้สร้างเอง |
| `loans` | หนี้/ให้ยืม |
| `bills`, `paid` | บิลประจำเดือน และสถานะการจ่ายแต่ละรอบ |
| `budget`, `bMon`, `bMode` | งบรวม งบเฉพาะรายเดือน โหมดงบ (`same` เท่ากันทุกเดือน, `month` กำหนดรายเดือน) |
| `gb`, `gbOn` | งบรายหมวด และสวิตช์เปิดใช้ |
| `sd` | วันตัดรอบเดือน |
| `uh` | วันหยุดที่ผู้ใช้เพิ่มเอง (`YYYY-MM-DD`) |
| `holOn`, `wkOn` | เลื่อนตามวันหยุดนักขัตฤกษ์ และวันเสาร์อาทิตย์ |
| `theme`, `accent` | ธีมและสี |
| `nid`, `lid`, `bid` | ตัวนับ id ถัดไปของรายการ หนี้ และบิล |
| `_at` | เวลาแก้ล่าสุด ใช้ตัดสินเวลา sync |

ถ้าเพิ่มฟิลด์ใหม่ ให้เติมค่าเริ่มต้นใน `norm()` เพื่อให้ข้อมูลเก่าที่ไม่มีฟิลด์นั้นยังเปิดได้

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
  W->>P: ส่ง Push แบบไม่มีเนื้อหา (t = due)
  P-->>A: ส่งต่อถึงเครื่อง
  Note over A: sw.js อ่านรายการบิลจาก IndexedDB แล้วสร้างข้อความเอง
  W->>K: ถ้าตอบ 404 หรือ 410 ให้ลบ subscription
```

จุดออกแบบสำคัญ: Worker ส่งแค่สัญญาณ (`{t:'due', lead}`) เข้ารหัส aes128gcm พร้อม VAPID **ข้อความแจ้งเตือนจริง (ชื่อบิล ยอดเงิน) ประกอบใน `sw.js` จาก IndexedDB** (ฐาน `jotbath` ตาราง `kv` คีย์ `due`) ที่แอปเขียนไว้ จึงไม่มีข้อมูลการเงินผ่าน Worker เลย

| Endpoint | หน้าที่ |
|---|---|
| `GET /` | เช็กสถานะ ตอบ `{"ok":true,"app":"jotbath-push"}` |
| `POST /subscribe` | บันทึก subscription พร้อม `days` (1-31), `lead` (เตือนล่วงหน้า 0, 1 หรือ 3 วัน), `hour` (0-23 เวลาไทย) |
| `POST /unsubscribe` | ลบ subscription ตาม `endpoint` |
| `POST /test` | ส่ง push ทดสอบ |

- CORS จำกัดเฉพาะ origin ใน `ALLOWED_ORIGIN`
- วันที่ 29-31 ในเดือนที่ไม่มีวันนั้น เตือนวันสุดท้ายของเดือน
- บน iOS ต้องใช้ iOS 16.4 ขึ้นไป และเพิ่มไปยังหน้าจอโฮมก่อน ถึงจะขออนุญาตแจ้งเตือนได้ ทดสอบ push ต้องใช้เครื่องจริง

## ออกเวอร์ชันใหม่

ใช้เลขเวอร์ชันแบบ `หลัก.รอง.แก้` (เช่น 1.1.0): แก้บั๊กอย่างเดียวเพิ่มตัวท้าย เพิ่มหรือเปลี่ยนหน้าจอเพิ่มตัวกลาง เปลี่ยนรูปแบบข้อมูลใน `jotbath.json` เพิ่มตัวหน้า ทุกครั้งที่ออกเวอร์ชัน แก้ 3 ที่ให้ตรงกัน:

1. `index.html`: ค่า `APP_VER` และ `APP_DATE` (แสดงท้ายหน้าตั้งค่า)
2. `sw.js`: ค่า `V` เป็น `jb-v<เวอร์ชัน>` เบราว์เซอร์จะติดตั้ง Service Worker ใหม่และล้างแคชเก่า
3. `CHANGELOG.md`: เพิ่มหัวข้อเวอร์ชันใหม่ไว้บนสุด

ผู้ใช้ที่ติดตั้งแอปไว้จะได้เวอร์ชันใหม่เมื่อเปิดแอปตอนออนไลน์ ถ้ายังเห็นของเก่า ให้ปิดแอปแล้วเปิดใหม่อีกครั้ง

## ดูแลรายปี

- เพิ่มวันหยุดที่เปลี่ยนวันทุกปี (วันพระใหญ่ วันชดเชย วันหยุดพิเศษ) ในตัวแปร `BH` ของ `index.html` ตอนนี้มีข้อมูลปี 2569-2570 ส่วนวันหยุดที่ตรงวันเดิมทุกปี (`THHOL`) แสดงเองอัตโนมัติ
- ตรวจเกณฑ์ภาษีและเพดานค่าลดหย่อน (ฝังอยู่ในโค้ด) ต้นปีทุกปี
- ตัวเลือกปีในหน้าสรุปและกราฟเพิ่มเองอัตโนมัติ
- ถ้าแก้รายการไฟล์ที่ cache ใน `sw.js` (`SHELL`) ต้องเปลี่ยนค่า `V` ด้วย (ทำพร้อมการออกเวอร์ชันได้เลย)

## ข้อจำกัดและความเป็นส่วนตัว

- Google Cloud อยู่ในโหมด Testing: เฉพาะ Gmail ที่เพิ่มเป็น test user (สูงสุด 100 คน) login ได้ ถ้าจะเปิดสาธารณะต้องส่งให้ Google verify
- การ sync เป็นแบบ "ชุดล่าสุดชนะ" ทั้งไฟล์ ไม่ merge รายรายการ ใช้หลายเครื่องพร้อมกันอาจทับกันได้
- ข้อมูลทั้งหมดอยู่ในไฟล์เดียว ถ้ามีรายการหลายหมื่นรายการอาจช้า
- private key ของ VAPID เก็บเป็น Secret ใน Cloudflare ห้ามใส่ใน repo

## แนวทางต่อยอด

- แยก `index.html` เป็นหลายไฟล์/โมดูล และเพิ่ม build step (เช่น Vite) ถ้าโค้ดโตขึ้น
- ย้ายไป OAuth แบบ authorization code + PKCE เพื่อได้ refresh token (ไม่ต้อง login ใหม่ทุกชั่วโมง) ต้องมีตัวกลางแลก token
- เพิ่มการ merge ระดับรายการเมื่อ sync แทนการเขียนทับทั้งไฟล์
- เขียนชุดทดสอบสำหรับฟังก์ชันคำนวณ (`cycle`, ภาษี, สรุปรายเดือน)
- ใน `index.html` มีฟังก์ชันชื่อลงท้าย `Old` (`vSummaryOld`, `vTaxOld`, `vAccountOld`, `vSheetOld`) ซึ่งน่าจะเป็นโค้ดเวอร์ชันเก่า ตรวจว่าไม่มีการเรียกใช้แล้วค่อยลบ
