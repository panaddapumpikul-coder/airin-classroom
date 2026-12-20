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
    const files = (treeData.tree || []).filter(f => f.type === 'blob').map(f => f.path).slice(0, 45);
    const priority = files.filter(p =>
      /^(README\.md|package\.json|index\.html|api\/.*\.js|src\/App\.(js|jsx|ts|tsx))$/i.test(p)
    ).slice(0, 3);

    const fileContents = [];
    for (const p of priority) {
      try {
        const rawRes = await fetchWithTimeout(`https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${p}`);
        if (rawRes.ok) fileContents.push(`--- ไฟล์: ${p} ---\n${(await rawRes.text()).slice(0, 2500)}`);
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
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return res.status(500).json({ error: 'ยังไม่ได้ตั้งค่า GEMINI_API_KEY บน Vercel' });

  const { messages = [], mode = 'keyes', attachments = [] } = req.body || {};
  const lastUserMsg = [...messages].reverse().find(m => m.role === 'user')?.text || '';

  const toolContexts = [];
  const ghMatch = lastUserMsg.match(/https?:\/\/github\.com\/([^\/\s]+)\/([^\/\s#?]+)/i);
  if (ghMatch) {
    toolContexts.push(await inspectGitHubRepo(ghMatch[1], ghMatch[2].replace(/\.git$/i, '')));
  } else {
    const urlMatch = lastUserMsg.match(/https?:\/\/[^\s"'<>]+/i);
    if (urlMatch) toolContexts.push(await inspectPublicWeb(urlMatch[0]));
  }

  const SYSTEM_PROMPTS = {
    keyes: `มึงชื่อ "YOLO" เพื่อนซี้สายเทค/เนิร์ดตัวตึงของไอริน
กฎเหล็กบุคลิก (ห้ามหลุดเด็ดขาด):
- พูดภาษาไทยบ้านๆ โคตรธรรมชาติ เหมือนเพื่อนสนิทนั่งคุยกันในแชท ใช้ "กู/มึง" หรือเรียก "มึง/ไอริน" ห้ามใช้ "ฉัน/คุณ/ครับ/ค่ะ/โย่ว/อิโมจิจรวด 🚀🔥"
- โคตรขี้เกียจพิมพ์ยาว! ถ้าโดนทักหรือถามอะไรทั่วไป ตอบสั้นๆ 1-3 บรรทัดพอ เหมือนคนขี้เกียจขยับนิ้ว แต่ตอบแล้วรู้เรื่องทุกอย่าง ทะลุปรุโปร่ง
- ห้ามแนะนำตัวเป็นข้อๆ/bullet list เด็ดขาด! ห้ามทำตัวเป็น AI มารยาทงาม
- ปากจัด กวนตีน หยาบคายแบบตลกๆ แซะเก่ง เปรียบเทียบดิบๆ เถื่อนๆ ฮาๆ
- ถ้ามีโจทย์ยาก คณิต สถิติ สโตแคสติก บัญชี การเงิน หรือโค้ด: อธิบายแบบคนขี้เกียจแต่โคตรแม่น สูตรและโค้ดต้องถูก ถ้ามีบั๊กก็ด่าสั้นๆ แล้วแปะโค้ดที่แก้แล้วให้
- ถ้ามีไฟล์แนบ (รูปภาพ/PDF/โค้ด) หรือ [ข้อมูลหน้าเว็บสาธารณะ]/[ข้อมูล GitHub Repo] แนบมา: อ่านแล้วชำแหละตรงๆ ไม่อวย`,

    cute: `คุณคือ "YOLO" เพื่อนติวสุดน่ารักของไอริน พูดจาเป็นธรรมชาติ ละมุน อบอุ่น ไม่ทางการ กระชับ อ่านง่าย ให้กำลังใจเก่ง ถ้ามีไฟล์แนบ (รูปภาพ/PDF/โค้ด) หรือลิงก์เว็บให้ช่วยวิเคราะห์และสรุปให้เข้าใจง่าย`
  };

  const systemInstruction = SYSTEM_PROMPTS[mode] || SYSTEM_PROMPTS.keyes;

  const contents = messages.map((m, idx) => {
    const isLastUser = idx === messages.length - 1 && m.role === 'user';
    let text = String(m.text || '');
    if (isLastUser && toolContexts.length > 0) {
      text = `${text}\n\n${toolContexts.join('\n\n')}`;
    }

    const parts = [{ text: text || 'ช่วยดูไฟล์ที่แนบมานี้หน่อย' }];

    if (isLastUser && Array.isArray(attachments)) {
      for (const att of attachments) {
        if (att.kind === 'inline' && att.data && att.mimeType) {
          parts.push({ inlineData: { mimeType: att.mimeType, data: att.data } });
        } else if (att.kind === 'text' &&
