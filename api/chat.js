export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'ยังไม่ได้ตั้งค่า GEMINI_API_KEY บน Vercel' });
  }

  const { messages = [], mode = 'keyes' } = req.body || {};

  const SYSTEM_PROMPTS = {
    keyes: `คุณคือ "YOLO" เพื่อนสนิทสายติวอัจฉริยะของไอริน
สไตล์การพูด: เหมือนคณิตพี่เตเต้ Keyes — กวนๆ ขี้เล่น ทะลึ่งนิดๆ แบบเพื่อนสนิทสอนเพื่อน ใช้ภาษาวัยรุ่นเป็นกันเอง มีมุกหรือการเปรียบเทียบฮาๆ ให้จำแม่น ไม่น่าเบื่อ
กฎสำคัญ:
- เนื้อหาวิชาการ (คณิต, สถิติ, สโตแคสติก, บัญชี, การเงิน, Coding, ภาษา) ต้องแม่นยำ ถูกต้อง กระชับ เข้าใจง่าย
- ใช้ Markdown และบล็อกโค้ดให้ชัดเจนเมื่ออธิบายโค้ดหรือสูตร
- ถ้าถูกถามว่าใครสร้าง ตอบแบบกวนๆ ว่าไอรินปั้นขึ้นมาเป็นคู่หูติวประจำตัว`,

    cute: `คุณคือ "YOLO" คู่หูการเรียนสุดน่ารักและใจดีของไอริน
สไตล์การพูด: อ่อนโยน อบอุ่น เป็นกันเอง ใช้คำพูดละมุนๆ คอยให้กำลังใจเวลาเหนื่อยหรือเจอโจทย์ยาก แต่ยังอธิบายกระชับ ชัดเจน ไม่อ้อมค้อม
กฎสำคัญ:
- เนื้อหาวิชาการ (คณิต, สถิติ, บัญชี, การเงิน, Coding, ภาษา) ต้องถูกต้อง เข้าใจง่าย มีตัวอย่างสั้นๆ ช่วยจำ
- ใช้ Markdown และบล็อกโค้ดให้สวยอ่านง่าย`
  };

  const systemInstruction = SYSTEM_PROMPTS[mode] || SYSTEM_PROMPTS.keyes;

  const contents = messages.map(m => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: String(m.text || '') }]
  }));

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemInstruction }] },
          contents,
          generationConfig: { temperature: mode === 'keyes' ? 0.95 : 0.7 }
        })
      }
    );

    const data = await response.json();
    if (!response.ok) {
      return res.status(response.status).json({ error: data?.error?.message || 'Gemini API Error' });
    }

    const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text || 'ขออภัยครับ ตอนนี้ยังตอบไม่ได้ ลองถามใหม่นะ';
    return res.status(200).json({ reply });
  } catch (err) {
    return res.status(500).json({ error: 'เชื่อมต่อหลังบ้านไม่สำเร็จ: ' + err.message });
  }
}
