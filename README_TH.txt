เทพฟุตบอล API Proxy — คู่มือภาษาไทย

1) สร้าง GitHub Repository ใหม่ชื่อ thepfootball-api
2) อัปโหลดไฟล์ทั้งหมดในโฟลเดอร์นี้ไว้ที่ root ของ Repository
3) Render: New + -> Web Service -> เลือก Repository thepfootball-api
4) Runtime: Node; Build Command: npm install; Start Command: npm start
5) Environment Variables:
   API_FOOTBALL_KEY = วาง API KEY ของคุณ (อย่าส่งให้ใคร)
   FRONTEND_ORIGIN = URL เว็บไซต์หน้าเว็บจริง เช่น https://ชื่อเว็บ.onrender.com
6) Deploy แล้วทดสอบ https://ชื่อ-backend.onrender.com/api/health
   ควรได้ status เป็น ok และ keyConfigured เป็น true

Endpoints:
GET /api/health
GET /api/fixtures?date=YYYY-MM-DD
GET /api/fixtures?league=39&season=2026
GET /api/standings?league=39&season=2026
GET /api/teams/statistics?league=39&season=2026&team=33
GET /api/odds?fixture=FIXTURE_ID

หมายเหตุ:
- ความพร้อมของข้อมูล odds/ลีก/ฤดูกาลขึ้นกับแพ็กเกจ API-Football
- Render Free อาจพักบริการเมื่อไม่มีการใช้งาน
- Proxy นี้เป็น Backend เริ่มต้น ยังไม่ได้เชื่อมหน้าเว็บ frontend โดยอัตโนมัติ
- ห้ามใส่ API KEY ใน index.html หรือส่ง API KEY ในแชต
