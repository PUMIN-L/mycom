# site-navigation-auth Specification

## Purpose
TBD - created by archiving change rename-adminpanel-unblock-content. Update Purpose after archive.

## Requirements

### Requirement: Admin Panel อยู่ที่ /lol และต้อง login เท่านั้น
หน้า hub ระบบจัดการ (ปุ่มไปยังเครื่องมือแอดมินทั้งหมด) SHALL อยู่ที่ `/lol`
(เดิมคือ `/adminpanel`) เข้าถึงได้เฉพาะ admin ที่ login แล้ว (proxy redirect ไป
หน้า login ที่ `/loginlol`) และ SHALL ไม่ถูก index (meta noindex ในหน้าเอง)

ที่อยู่ `/lol` ไม่ใช่ความลับ — การ login คือสิ่งที่ป้องกัน ที่อยู่แค่ช่วยกันบอทที่
เดาทาง กฎคือ **ผู้เข้าชมที่ยังไม่ login SHALL ไม่ถูกเซิร์ฟเวอร์บอกที่อยู่ใหม่**: ไม่อยู่ใน
robots.txt (ไฟล์นี้เปิดเผยต่อทุกคน) และไม่ถูก redirect มาจากที่อยู่เก่า (ที่อยู่อยู่ใน
JavaScript ของเว็บ สำหรับลิงก์ที่ admin ที่ login แล้วเห็น)

#### Scenario: guest เปิด /lol
- **WHEN** ผู้ที่ยังไม่ login เปิด `/lol` (หรือหน้าใต้ `/lol`)
- **THEN** ถูก redirect ไป `/loginlol?next=` พร้อมที่อยู่ที่ขอมา

#### Scenario: guest เปิดที่อยู่เก่า /adminpanel
- **WHEN** ผู้ที่ยังไม่ login (หรือมี session ที่ลายเซ็นไม่ถูกต้อง) เปิด `/adminpanel`
  หรือหน้าใต้มัน
- **THEN** ถูก redirect ไป `/loginlol?next=/adminpanel` (ที่อยู่ที่ขอมา — **ไม่** ใช่
  `/lol`) ไม่มีที่ใดในคำตอบที่บอกที่อยู่ใหม่

#### Scenario: admin ที่ login แล้วเปิดที่อยู่เก่า
- **WHEN** ผู้ที่มี session ที่ลายเซ็นถูกต้องเปิด `/adminpanel` หรือ `/adminpanel/x?a=1`
- **THEN** ถูก redirect (307) ไป `/lol` หรือ `/lol/x?a=1` — path ส่วนที่เหลือและ
  query คงเดิม เทียบทีละ segment (`/adminpanelx` ไม่ใช่ที่อยู่เก่า) และ cookie
  `has_session` ถูกตั้งบน redirect นี้เหมือนหน้าอื่นที่ผ่าน proxy

#### Scenario: bookmark เก่า /showcase
- **WHEN** เปิด `/showcase` (path ตรงตัว ไม่มี id ต่อท้าย)
- **THEN** ถูก redirect ไป `/adminpanel` (ไม่ไป `/lol` ตรง ๆ เพราะจะบอกที่อยู่ใหม่แก่
  ทุกคน) แล้ว proxy จัดการต่อ: guest ไปหน้า login, admin ที่ login แล้วไป `/lol`

#### Scenario: robots.txt
- **WHEN** bot อ่าน `/robots.txt`
- **THEN** ไม่มี `/lol` อยู่ในไฟล์ (ยังมี `/adminpanel` และ `/login`; `/login` เป็น
  prefix จึงครอบคลุม `/loginlol` ด้วย) และหน้า `/lol` มี meta noindex ของตัวเอง

### Requirement: หน้า login อยู่ที่ /loginlol
หน้า login SHALL อยู่ที่ `/loginlol` (เดิมคือ `/login`) ที่อยู่นี้เขียนที่เดียวเป็น
ค่าคงที่ `LOGIN_PATH` (`app/lib/loginPath.ts`) และทุกลิงก์/redirect ไปหน้า login
SHALL อ่านจากค่านั้น ที่อยู่นี้ไม่ซ่อน — ทุกหน้าแอดมินส่งผู้ที่ยังไม่ login มาที่นี่
API (`/api/auth/login…`) cookie และ `/forgot-password` ไม่ย้าย

#### Scenario: bookmark เก่า /login
- **WHEN** เปิด `/login` (path ตรงตัว) พร้อม query ใด ๆ
- **THEN** ถูก redirect (ไม่ถาวร) ไป `/loginlol` โดย query คงเดิม

#### Scenario: login แล้วกลับไปหน้าเดิม
- **WHEN** ผู้ใช้ login ที่ `/loginlol?next=…`
- **THEN** ไปที่หน้าของเว็บนี้ที่ `next` ระบุ (ไม่ไปเว็บอื่น, ไม่ไป `/login` หรือ `/loginlol`
  อีก) ถ้าไม่มี `next` ไป `/lol` และ `next=/adminpanel` จากแท็บหรือ bookmark เก่ายังรับได้
  (proxy ย้ายไป `/lol` ต่อ)

#### Scenario: ลิงก์จากสติกเกอร์ QR
- **WHEN** ผู้ที่ยังไม่ login สแกน QR ที่เปิด `/assets/…` หรือ `/stock/…`
- **THEN** ถูก redirect ไป `/loginlol?next=` พร้อมหน้านั้น และหลัง login กลับมาที่หน้านั้น

### Requirement: หน้าเนื้อหา /showcase/{id} เป็น public เสมอ
หน้าเนื้อหาสินค้า `/showcase/{id}` และ gateway `/showcase/product/{productId}`
SHALL เปิดดูได้โดย **ไม่ต้อง login** — เป็นหน้าที่ลูกค้าทุกคนดูได้, อยู่ใน
sitemap, ถูก crawl/index ได้ (robots ไม่บล็อก) ปุ่มแก้ไข/ลบบนหน้ายังแสดง
เฉพาะเมื่อ login แล้ว (client-side) และ API ที่แก้ข้อมูลยังถูก gate ด้วย
requireAuth ฝั่ง server เหมือนเดิม

#### Scenario: ลูกค้าดูเนื้อหาเครื่อง
- **WHEN** ผู้ที่ไม่ได้ login เปิด `/showcase/1783184955559`
- **THEN** เห็นเนื้อหาเต็ม (HTTP 200) ไม่ถูก redirect ไป login

#### Scenario: Google crawl ตาม sitemap
- **WHEN** bot เปิด URL `/showcase/{id}` ที่ประกาศใน sitemap
- **THEN** ได้ HTTP 200 พร้อมเนื้อหา (ไม่ใช่ 307 → /loginlol) — sitemap กับ
  พฤติกรรมจริงต้องตรงกันเสมอ

### Requirement: ไม่มีลิงก์สาธารณะพาไปหน้าแอดมิน
ลิงก์บนหน้า public (เช่น หน้า 404) SHALL ไม่ชี้ไป `/lol` — ลิงก์ไป
Admin Panel ปรากฏเฉพาะบริบทที่ login แล้ว (เช่น Footer เมื่อ isLoggedIn)

#### Scenario: หน้า 404
- **WHEN** ผู้ใช้ทั่วไปเจอหน้า not-found
- **THEN** ปุ่มนำทางพาไปหน้า public (`/`, `/catalog`) เท่านั้น
