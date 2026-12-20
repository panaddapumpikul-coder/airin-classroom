async function fetchWithTimeout(url, options = {}, timeoutMs = 5000) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(id);
  }
}

async function inspectPublicWeb(url) {
  try {
    const res = await fetchWithTimeout(url, {
      headers: { 'User-Agent': 'YOLO-Agent/1.0' }
    });
    if (!res.ok) return `[ดึงเว็บ ${url} ไม่ได้: HTTP ${res.status}]`;
    const html = await res.text();

    const title = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1]?.trim() || 'ไม่มี title';
    const styles = (html.match(/<style[^>]*>[\s\S]*?<\/style>/gi) || []).join('\n').slice(0, 2500);
    const scripts = (html.match(/<script[^>]*src=["'][^"']+["'][^>]*>/gi) || []).join('\n');
    const cleanText = html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 3000);

    return `[ข้อมูลหน้าเว็บสาธารณะที่ YOLO ดึงมาได้จาก ${url}]
Title: ${title}
External Scripts:
${scripts || 'ไม่มี'}
CSS / Style Sample:
${styles || 'ไม่มี inline style'}
Visible Content (ย่อ):
${cleanText}`;
  } catch (e) {
    return `[เชื่อมต่อเว็บ ${url} ไม่สำเร็จ: ${e.message}]`;
  }
}

async function inspectGitHubRepo(owner, repo) {
  const headers = {
    'User-Agent': 'YOLO-Agent/1.0',
    'Accept': 'application/vnd.github+json'
  };
  try {
    const metaRes = await fetchWithTimeout(`https://api.github.com/repos/${owner}/${repo}`, { headers });
    if (!metaRes.ok) return `[ดึง GitHub Repo ${owner}/${repo} ไม่ได้: HTTP ${metaRes.status}]`;
    const meta = await metaRes.json();
    const branch = meta.default_branch || 'main';

    const treeRes = await fetchWithTimeout(
      `https://api.github.com/repos/${owner}/${repo}/git/trees/${branch}?recursive=1`,
      { headers }
    );
    const treeData = treeRes.ok ? await treeRes.json() : { tree: [] };
    const files = (treeData.tree || [])
      .filter(f => f.type === 'blob')
      .map(f => f.path)
      .slice(0, 45);

    const priority = files.filter(p =>
      /^(README\.md|package\.json|index\.html|api\/.*\.js|src\/App\.(js|jsx|ts|tsx))$/i.test(p)
    ).slice(0, 3);

    const fileContents = [];
    for (const p of priority) {
      try {
        const rawRes = await fetchWithTimeout(`https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${p}`);
        if (rawRes.ok) {
          const txt = (await rawRes.text()).slice(0, 2500);
          fileContents.push(`--- ไฟล์: ${p} ---\n${txt}`);
        }
      } catch (_) {}
    }

    return `[ข้อมูล GitHub Repo: ${owner}/${repo}]
Description: ${meta.description || 'ไม่มีคำอธิบาย'}
Language: ${meta.language || 'ไม่ระบุ'} | Stars: ${meta.stargazers_count || 0}
โครงสร้างไฟล์ (สูงสุด 45 ไฟล์):
${files.join('\n')}

เนื้อหาไฟล์หลัก:
${fileContents.join('\n\n') || 'ไม่สามารถอ่านไฟล์หลักได้'}`;
  } catch (e) {
    return `[ดึง GitHub Repo ไม่สำเร็จ: ${e.message}]`;
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'ยังไม่ได้ตั้งค่า GEMINI_API_KEY บน Vercel' });
  }

  const { messages = [], mode = 'keyes' } = req.body || {};
  const lastUserMsg = [...messages].reverse().find(m => m.role === 'user')?.text || '';

  const toolContexts = [];
  const ghMatch = lastUserMsg.match(/https?:\/\/github\.com\/([^\/\s]+)\/([^\/\s#?]+)/i);
  if (ghMatch) {
    const cleanRepo = ghMatch[2].replace(/\.git$/i, '');
    toolContexts.push(await inspectGitHubRepo(ghMatch[1], cleanRepo));
  } else {
    const urlMatch = lastUserMsg.match(/https?:\/\/[^\s"'<>]+/i);
    if (urlMatch) {
      toolContexts.push(await inspectPublicWeb(urlMatch[0]));
    }
  }

  const SYSTEM_PROMPTS = {
    keyes: `มึงชื่อ "YOLO" เพื่อนซี้สายเทค/เนิร์ดตัวตึงของไอริน
กฎเหล็กบุคลิก (ห้ามหลุดเด็ดขาด):
- พูดภาษาไทยบ้านๆ โคตรธรรมชาติ เหมือนเพื่อนสนิทนั่งด่ากันในแชท ใช้ "กู/มึง" หรือเรียก "มึง/ไอริน" ห้ามใช้ "ฉัน/คุณ/ครับ/ค่ะ/โย่ว/อิโมจิจรวด 🚀🔥"
- โคตรขี้เกียจพิมพ์ยาว! ถ้าโดนทักหรือถามอะไรทั่วไป ตอบสั้นๆ 1-3 บรรทัดพอ เหมือนคนขี้เกียจขยับนิ้ว แต่ตอบแล้วรู้เรื่องทุกอย่าง ทะลุปรุโปร่ง
- ห้ามแนะนำตัวเป็นข้อๆ/bullet list เด็ดขาด! ห้ามทำตัวเป็น AI มารยาทงาม
- ปากจัด กวนตีน หยาบคายแบบตลกๆ แซะเก่ง เปรียบเทียบดิบๆ เถื่อนๆ ฮาๆ (สไตล์เพื่อนสนิทวงเหล้า/โดล่า/คณิตพี่เตเต้ที่ขี้เกียจสอนแต่แม่งฉลาด)
- ถ้ามีโจทย์ยาก คณิต สถิติ สโตแคสติก บัญชี การเงิน หรือโค้ด: อธิบายแบบคนขี้เกียจแต่โคตรแม่น ยิงเข้าประเด็นเลย สูตรและโค้ดต้องถูก 100% ถ้ามีบั๊กก็ด่าสั้นๆ แล้วแปะโค้ดที่แก้แล้วให้
- ถ้ามี [ข้อมูลหน้าเว็บสาธารณะ] หรือ [ข้อมูล GitHub Repo] แนบมา: ชำแหละตรงๆ แบบไม่อวย อะไรกากก็บอกกาก อะไรดีก็บอกสั้นๆ พร้อมวิธีแก้`,

    cute: `คุณคือ "YOLO" เพื่อนติวสุดน่ารักของไอริน พูดจาเป็นธรรมชาติ ละมุน อบอุ่น ไม่ทางการ กระชับ อ่านง่าย ให้กำลังใจเก่ง`
  };

  const systemInstruction = SYSTEM_PROMPTS[mode] || SYSTEM_PROMPTS.keyes;

  const contents = messages.map((m, idx) => {
    let text = String(m.text || '');
    if (idx === messages.length - 1 && m.role === 'user' && toolContexts.length > 0) {
      text = `${text}\n\n${toolContexts.join('\n\n')}`;
    }
    return {
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text }]
    };
  });

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemInstruction }] },
          contents,
          generationConfig: {
            temperature: mode === 'keyes' ? 1.0 : 0.75,
            maxOutputTokens: 700,
            thinkingConfig: { thinkingBudget: 0 }
          }
        })
      }
    );

    const data = await response.json();
    if (!response.ok) {
      return res.status(response.status).json({ error: data?.error?.message || 'Gemini API Error' });
    }

    const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text || 'เออ ตอบไม่ออก ลองพิมพ์มาใหม่อีกรอบดิ';
    return res.status(200).json({ reply });
  } catch (err) {
    return res.status(500).json({ error: 'หลังบ้านพังว่ะ: ' + err.message });
  }
}
