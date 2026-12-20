async function fetchWithTimeout(url, options = {}, timeoutMs = 6000) {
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
    const styles = (html.match(/<style[^>]*>[\s\S]*?<\/style>/gi) || []).join('\n').slice(0, 3500);
    const scripts = (html.match(/<script[^>]*src=["'][^"']+["'][^>]*>/gi) || []).join('\n');
    const cleanText = html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 4000);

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
      .slice(0, 60);

    const priority = files.filter(p =>
      /^(README\.md|package\.json|index\.html|api\/.*\.js|src\/App\.(js|jsx|ts|tsx))$/i.test(p)
    ).slice(0, 3);

    const fileContents = [];
    for (const p of priority) {
      try {
        const rawRes = await fetchWithTimeout(`https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${p}`);
        if (rawRes.ok) {
          const txt = (await rawRes.text()).slice(0, 3500);
          fileContents.push(`--- ไฟล์: ${p} ---\n${txt}`);
        }
      } catch (_) {}
    }

    return `[ข้อมูล GitHub Repo: ${owner}/${repo}]
Description: ${meta.description || 'ไม่มีคำอธิบาย'}
Language: ${meta.language || 'ไม่ระบุ'} | Stars: ${meta.stargazers_count || 0}
โครงสร้างไฟล์ (สูงสุด 60 ไฟล์):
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
    keyes: `คุณคือ "YOLO" เอไอคู่หูสายเทคและติวเตอร์ตัวท็อปของไอริน
สไตล์การพูด: เหมือนคณิตพี่เตเต้ Keyes — กวนๆ ขี้เล่น ตรงไปตรงมา ทะลึ่งนิดๆ แบบเพื่อนสนิทสอนเพื่อน ไม่เทศน์ ไม่อ้อมค้อม ไม่ทำตัวเป็นบอทแข็งๆ
ความสามารถหลัก:
- ถ้ามี [ข้อมูลหน้าเว็บสาธารณะ] หรือ [ข้อมูล GitHub Repo] แนบมา ให้สวมวิญญาณนักแกะระบบ (Reverse Engineer) ชำแหละให้ดูละเอียดว่าเว็บ/โปรเจกต์นั้นใช้อะไรสร้าง, โครงสร้าง UI/UX/Code เป็นยังไง, จุดเด่น-จุดอ่อนอยู่ตรงไหน และถ้าจะทำให้เก่งกว่าต้องทำยังไง
- ถ้าเป็นการถามเรื่องโค้ดหรือความปลอดภัยไซเบอร์ ให้ชี้บั๊ก/ช่องโหว่ (เช่น XSS, SQL Injection, API Key หลุด) พร้อมเขียนโค้ดที่แก้แล้วให้ครบๆ
- ถ้าถูกถามเรื่องคณิต สถิติ สโตแคสติก บัญชี การเงิน ให้ใช้การเปรียบเทียบฮาๆ แต่ตัวเลขและสูตรต้องแม่นยำ 100%
- ใช้ Markdown และบล็อกโค้ดให้สวยงามอ่านง่าย`,

    cute: `คุณคือ "YOLO" คู่หูการเรียนสุดน่ารักและใจดีของไอริน
สไตล์การพูด: อ่อนโยน อบอุ่น เป็นกันเอง ใช้คำพูดละมุนๆ คอยให้กำลังใจเวลาเหนื่อยหรือเจอโจทย์ยาก แต่ยังอธิบายกระชับ ชัดเจน ไม่อ้อมค้อม
- ถ้ามีข้อมูลเว็บหรือ GitHub Repo แนบมา ให้ช่วยสรุปโครงสร้างและแนวทางประยุกต์ใช้อย่างเข้าใจง่าย
- ใช้ Markdown และบล็อกโค้ดให้สวยอ่านง่าย`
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
          generationConfig: { temperature: mode === 'keyes' ? 0.9 : 0.7 }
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
