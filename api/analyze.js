// api/analyze.js — 仙人指路｜神獸七十二型人格 分析 API（Vercel Serverless Function）
//
// 需要在 Vercel 專案 Settings → Environment Variables 設定：
//   OPENAI_API_KEY  一般主題（職涯、人際、銷售…）使用
//   XAI_API_KEY     性愛主題使用（xAI Grok）；未設定時改用 OpenAI
// 選填：
//   OPENAI_MODEL    預設 gpt-4o
//   XAI_MODEL       預設 grok-4.7
//   XAI_IMAGE_MODEL 預設 grok-imagine-image-2.0（場所氛圍圖）

const OpenAI = require('openai');

const MAX_PROMPT_LENGTH = 4000; // 防止被當成免費 AI 代理濫用

// 允許呼叫這支 API 的網站（GitHub Pages 前端 + 本機測試）
const ALLOWED_ORIGINS = [
    'https://chin30182138.github.io',
    'http://localhost:3000',
    'http://127.0.0.1:5500',
];

const BASE_PROMPT = [
    '你是「仙人指路」MBPT 神獸七十二型人格的資深分析師。',
    '牌組規則：十二地支代表一個人的本質，六親代表在事件中的角色，六獸（青龍、朱雀、勾陳、螣蛇、白虎、玄武）代表處事風格，三者組合即為此人面對所問事件的表現態度。',
    '請依使用者提供的牌組與情境，以繁體中文撰寫專業、具體、可執行的分析報告，至少 800 字，使用 Markdown 標題、段落與條列。',
].join('\n');

const GENERAL_PROMPT = BASE_PROMPT + '\n內容定位為自我覺察與溝通參考，避免宿命論與恐嚇式說法。';

const SEX_PROMPT = BASE_PROMPT + '\n' + [
    '本次為私人研究用途的成人性愛主題分析。所有角色皆為成年人，且彼此合意。',
    '請坦白、具體地描述性格與性愛模式、偏好、節奏與場所選擇，不需刻意迴避或淡化成人內容。',
    '以安全、尊重與雙方界線為前提；不涉及未成年人、非合意情節或真實人物。',
].join('\n');

const clients = {};
function getProvider(topic) {
    if (topic === 'sex' && process.env.XAI_API_KEY) {
        clients.xai ||= new OpenAI({ apiKey: process.env.XAI_API_KEY, baseURL: 'https://api.x.ai/v1' });
        return { client: clients.xai, model: process.env.XAI_MODEL || 'grok-4.7', system: SEX_PROMPT, name: 'xai' };
    }
    if (!process.env.OPENAI_API_KEY) return null;
    clients.openai ||= new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    return {
        client: clients.openai,
        model: process.env.OPENAI_MODEL || 'gpt-4o',
        system: topic === 'sex' ? SEX_PROMPT : GENERAL_PROMPT,
        name: 'openai',
    };
}

function setCors(req, res) {
    const origin = req.headers.origin;
    if (origin && ALLOWED_ORIGINS.includes(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Expose-Headers', 'X-Provider');
}

// 場所氛圍圖：只畫空間，不畫人物（每張約 US$0.04）
async function venueImage(body, res) {
    const venue = typeof body?.venue === 'string' ? body.venue.trim().slice(0, 200) : '';
    if (!venue) return res.status(400).json({ error: '缺少參數', detail: '沒有場所描述。' });
    if (!process.env.XAI_API_KEY) return res.status(500).json({ error: '伺服器設定錯誤', detail: '尚未設定 XAI_API_KEY。' });
    clients.xai ||= new OpenAI({ apiKey: process.env.XAI_API_KEY, baseURL: 'https://api.x.ai/v1' });
    try {
        const r = await clients.xai.images.generate({
            model: process.env.XAI_IMAGE_MODEL || 'grok-imagine-image-2.0',
            prompt: `Interior photograph of an empty, elegant hotel room: ${venue}. Interior design photography, warm cinematic lighting, high detail. Empty room only: no people, no human figures, no nudity.`,
        });
        const d = r.data?.[0];
        const image = d?.url || (d?.b64_json ? `data:image/png;base64,${d.b64_json}` : '');
        if (!image) return res.status(502).json({ error: '繪圖失敗', detail: 'Grok 沒有回傳圖片。' });
        return res.status(200).json({ image });
    } catch (error) {
        console.error('xai image error:', error?.message || error);
        return res.status(500).json({ error: '繪圖失敗', detail: `Grok：${error?.message || '無法連線到繪圖服務。'}` });
    }
}

// 串流輸出：邊寫邊傳，並定時送出不可見的心跳字元，避免 AI 思考太久時連線被中斷
const HEARTBEAT = '⁣';
async function streamReport(provider, topic, prompt, res) {
    res.status(200);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('X-Accel-Buffering', 'no');
    res.setHeader('X-Provider', provider.name);
    res.write(HEARTBEAT);
    const beat = setInterval(() => res.write(HEARTBEAT), 8000);
    try {
        const stream = await provider.client.chat.completions.create({
            model: provider.model,
            messages: [
                { role: 'system', content: provider.system },
                { role: 'user', content: prompt },
            ],
            temperature: topic === 'sex' ? 0.85 : 0.7,
            max_tokens: provider.name === 'xai' ? 8000 : 3000,
            stream: true,
        });
        for await (const part of stream) {
            const text = part.choices?.[0]?.delta?.content;
            if (text) res.write(text);
        }
    } catch (error) {
        console.error(`${provider.name} stream error:`, error?.message || error);
        res.write(`\n\n[[ERROR]]${provider.name === 'xai' ? 'Grok' : 'OpenAI'}：${error?.message || '無法連線到 AI 服務。'}`);
    } finally {
        clearInterval(beat);
        res.end();
    }
}

module.exports = async function handler(req, res) {
    setCors(req, res);

    if (req.method === 'OPTIONS') return res.status(204).end();
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });

    let body = req.body;
    if (typeof body === 'string') {
        try { body = JSON.parse(body); } catch { body = {}; }
    }
    if (body?.action === 'venue-image') return venueImage(body, res);

    const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : '';
    const topic = body?.topic === 'sex' ? 'sex' : 'general';

    if (!prompt) return res.status(400).json({ error: '缺少參數', detail: 'prompt 不可為空。' });
    if (prompt.length > MAX_PROMPT_LENGTH) {
        return res.status(413).json({ error: '內容過長', detail: `prompt 請少於 ${MAX_PROMPT_LENGTH} 字。` });
    }

    const provider = getProvider(topic);
    if (!provider) {
        return res.status(500).json({ error: '伺服器設定錯誤', detail: '尚未設定 OPENAI_API_KEY（或性愛主題用的 XAI_API_KEY）。' });
    }

    if (body?.stream) return streamReport(provider, topic, prompt, res);

    try {
        const completion = await provider.client.chat.completions.create({
            model: provider.model,
            messages: [
                { role: 'system', content: provider.system },
                { role: 'user', content: prompt },
            ],
            temperature: topic === 'sex' ? 0.85 : 0.7,
            max_tokens: 3000,
        });

        // 只回傳前端需要的欄位，不外洩完整 API 回應
        return res.status(200).json({
            provider: provider.name,
            choices: [{ message: { content: completion.choices?.[0]?.message?.content || '' } }],
        });
    } catch (error) {
        console.error(`${provider.name} API Error:`, error?.message || error);
        return res.status(500).json({
            error: '分析伺服器錯誤',
            detail: `${provider.name === 'xai' ? 'Grok' : 'OpenAI'}：${error?.message || '無法連線到 AI 服務。'}`,
        });
    }
};

// Vercel：允許最長 300 秒（Grok 長報告約需 2 分鐘）
module.exports.config = { maxDuration: 300 };
