import express from 'express';
import Anthropic from '@anthropic-ai/sdk';

const app = express();
app.use(express.json());

const client = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
  baseURL: 'https://api.ofox.ai/anthropic'
});

async function getToken() {
  const r = await fetch('https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal', {
    method: 'POST', headers: {'Content-Type':'application/json'},
    body: JSON.stringify({app_id: process.env.FEISHU_APP_ID, app_secret: process.env.FEISHU_APP_SECRET})
  });
  const d = await r.json();
  return d.tenant_access_token;
}

// Detect if user wants image generation
function isImageRequest(text) {
  const keywords = ['画', '绘', '生成图', '制作图', '图片', 'draw', 'image', 'generate image', 'create image', 'paint', '画一', '画个', '画张'];
  return keywords.some(k => text.toLowerCase().includes(k));
}

// Extract image prompt from text
function extractImagePrompt(text) {
  // Remove common Chinese prefixes
  return text
    .replace(/^(帮我|请|你能|能不能|给我|来一张|来一个|生成|制作|画一张|画一个|画个|画张|画|生成图片|生成一张|给我画|帮我画|画出)/g, '')
    .trim() || text;
}

// Generate image using 通义万相 (Alibaba DashScope)
async function generateImage(prompt) {
  // 先用 Claude 把中文翻译成英文
  const translateReply = await client.messages.create({
    model: 'anthropic/claude-sonnet-4.6', max_tokens: 200,
    messages: [{role:'user', content: `Translate this to English for an AI image generator. Reply with ONLY the English translation: "${prompt}"`}]
  });
  const englishPrompt = translateReply.content[0].text.trim();
  console.log('英文提示词:', englishPrompt);

  // 提交异步任务
  const response = await fetch('https://dashscope.aliyuncs.com/api/v1/services/aigc/text2image/image-synthesis', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${process.env.WANXIANG_API_KEY}`,
      'X-DashScope-Async': 'enable'
    },
    body: JSON.stringify({
      model: 'wanx2.1-t2i-turbo',
      input: { prompt: englishPrompt },
      parameters: { size: '1024*1024', n: 1 }
    })
  });
  const data = await response.json();
  if (!response.ok || data.code) throw new Error(`通义万相提交失败: ${JSON.stringify(data)}`);

  const taskId = data.output.task_id;
  console.log('任务ID:', taskId);

  // 轮询等待结果（最多等90秒）
  for (let i = 0; i < 30; i++) {
    await new Promise(r => setTimeout(r, 3000));
    const poll = await fetch(`https://dashscope.aliyuncs.com/api/v1/tasks/${taskId}`, {
      headers: { 'Authorization': `Bearer ${process.env.WANXIANG_API_KEY}` }
    });
    const pollData = await poll.json();
    console.log('任务状态:', pollData.output?.task_status);
    if (pollData.output?.task_status === 'SUCCEEDED') {
      return pollData.output.results[0].url;
    }
    if (pollData.output?.task_status === 'FAILED') throw new Error('图片生成任务失败');
  }
  throw new Error('图片生成超时');
}

// Download image and upload to Feishu, return image_key
async function uploadImageToFeishu(imageUrl, token) {
  // Download image
  const imgResponse = await fetch(imageUrl);
  if (!imgResponse.ok) throw new Error('Failed to download image');
  const imgBuffer = await imgResponse.arrayBuffer();
  const imgBytes = Buffer.from(imgBuffer);

  // Upload to Feishu using multipart form
  const boundary = '----FormBoundary' + Math.random().toString(36).slice(2);
  const CRLF = '\r\n';

  const header =
    `--${boundary}${CRLF}` +
    `Content-Disposition: form-data; name="image_type"${CRLF}${CRLF}` +
    `message${CRLF}` +
    `--${boundary}${CRLF}` +
    `Content-Disposition: form-data; name="image"; filename="image.png"${CRLF}` +
    `Content-Type: image/png${CRLF}${CRLF}`;
  const footer = `${CRLF}--${boundary}--${CRLF}`;

  const headerBuf = Buffer.from(header, 'utf-8');
  const footerBuf = Buffer.from(footer, 'utf-8');
  const body = Buffer.concat([headerBuf, imgBytes, footerBuf]);

  const uploadResponse = await fetch('https://open.feishu.cn/open-apis/im/v1/images', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${token}`,
      'Content-Type': `multipart/form-data; boundary=${boundary}`
    },
    body: body
  });

  if (!uploadResponse.ok) {
    const err = await uploadResponse.text();
    throw new Error(`Feishu image upload failed: ${err}`);
  }
  const uploadData = await uploadResponse.json();
  if (uploadData.code !== 0) throw new Error(`Feishu upload error: ${JSON.stringify(uploadData)}`);
  return uploadData.data.image_key;
}

const seen = new Set();

app.post('/webhook/event', async (req, res) => {
  const p = req.body;
  if (p.challenge) return res.json({challenge: p.challenge});
  res.json({code: 0});
  const msg = p.event?.message;
  if (!msg) return;
  const eid = p.header?.event_id;
  if (seen.has(eid)) return;
  seen.add(eid);
  const rawContent = JSON.parse(msg.content);
  const text = (rawContent.text || '').replace(/<[^>]+>/g,'').trim();
  if (!text) return;
  console.log('用户:', text);

  try {
    const token = await getToken();

    if (isImageRequest(text)) {
      // Image generation path
      console.log('检测到图片请求，正在生成...');
      const imagePrompt = extractImagePrompt(text);
      console.log('图片描述:', imagePrompt);

      const imageUrl = await generateImage(imagePrompt);
      console.log('图片生成成功:', imageUrl);

      const imageKey = await uploadImageToFeishu(imageUrl, token);
      console.log('图片上传到飞书成功:', imageKey);

      await fetch(`https://open.feishu.cn/open-apis/im/v1/messages/${msg.message_id}/reply`, {
        method: 'POST',
        headers: {'Content-Type':'application/json', Authorization:`Bearer ${token}`},
        body: JSON.stringify({
          msg_type: 'image',
          content: JSON.stringify({image_key: imageKey})
        })
      });
    } else {
      // Text chat path
      const reply = await client.messages.create({
        model: 'anthropic/claude-sonnet-4.6', max_tokens: 1024,
        messages: [{role:'user', content: text}]
      });
      const replyText = reply.content[0].text;
      console.log('回复:', replyText);

      await fetch(`https://open.feishu.cn/open-apis/im/v1/messages/${msg.message_id}/reply`, {
        method: 'POST',
        headers: {'Content-Type':'application/json', Authorization:`Bearer ${token}`},
        body: JSON.stringify({msg_type:'text', content: JSON.stringify({text: replyText})})
      });
    }
  } catch(e) {
    console.error('错误:', e.message);
    try {
      const token = await getToken();
      await fetch(`https://open.feishu.cn/open-apis/im/v1/messages/${msg.message_id}/reply`, {
        method: 'POST',
        headers: {'Content-Type':'application/json', Authorization:`Bearer ${token}`},
        body: JSON.stringify({msg_type:'text', content: JSON.stringify({text: '抱歉，处理请求时出错了，请稍后重试。'})})
      });
    } catch(_) {}
  }
});

app.listen(3000, () => console.log('Bot running on port 3000'));
