import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

// Since ES modules are used, derive __dirname
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({ limit: '10mb' }));

const PORT = 3000;

// Initialize Google GenAI
const geminiApiKey = process.env.GEMINI_API_KEY;
let ai: GoogleGenAI | null = null;

if (geminiApiKey) {
  ai = new GoogleGenAI({
    apiKey: geminiApiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

// Helper to query OpenRouter
async function queryOpenRouter(apiKey: string, model: string, prompt: string) {
  const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': 'https://ytinsight.site',
      'X-Title': 'YTInsight',
    },
    body: JSON.stringify({
      model: model || 'openai/gpt-4o',
      max_tokens: 2000,
      temperature: 0.7,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content: 'You are YTInsight, a YouTube analytics AI. Always respond in valid JSON only. No markdown formatting, no code blocks, just raw parsable JSON.',
        },
        {
          role: 'user',
          content: prompt,
        },
      ],
    }),
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData?.error?.message || `OpenRouter returned status ${response.status}`);
  }

  const responseData = await response.json();
  const textContent = responseData.choices?.[0]?.message?.content || '{}';
  return textContent;
}

// Helper to query Gemini
async function queryGemini(prompt: string) {
  if (!ai) {
    throw new Error('Gemini API key is not configured on this server. Please enter an OpenRouter key in Settings.');
  }

  const response = await ai.models.generateContent({
    model: 'gemini-3.5-flash',
    contents: prompt,
    config: {
      systemInstruction: 'You are YTInsight, an expert AI-Powered YouTube analytics system. Analyze the request and return raw JSON matching the requested fields. Always respond with raw valid JSON. Do NOT include markdown code fences (like ```json), no backticks, no wrap, just clean parsable JSON.',
      responseMimeType: 'application/json',
      temperature: 0.7,
    },
  });

  const text = response.text;
  if (!text) {
    throw new Error('Received empty response from Gemini API.');
  }
  return text;
}

// AI Analysis Proxy API
app.post('/api/analyze', async (req, res) => {
  const { type, prompt, model, orKey } = req.body;

  if (!prompt) {
    return res.status(400).json({ error: 'Prompt is required.' });
  }

  try {
    let resultText = '';
    // Use OpenRouter if key is specified
    if (orKey) {
      resultText = await queryOpenRouter(orKey, model, prompt);
    } else {
      // Fallback to Server-Side Gemini API
      resultText = await queryGemini(prompt);
    }

    // Try parsing to verify it is valid JSON, if not try cleaning code fences
    let cleanedText = resultText.trim();
    if (cleanedText.startsWith('```')) {
      cleanedText = cleanedText.replace(/^```json\s*/i, '').replace(/```$/, '').trim();
    }

    let parsedResult;
    try {
      parsedResult = JSON.parse(cleanedText);
    } catch (parseError) {
      console.warn('JSON parsing failed. Returning raw text.', resultText);
      parsedResult = { rawText: resultText, summary: 'Output was not in strict JSON format.' };
    }

    res.json(parsedResult);
  } catch (error: any) {
    console.error('Analysis error:', error);
    res.status(500).json({ error: error.message || 'An error occurred during AI analysis.' });
  }
});

// Keywords API
app.post('/api/keywords', async (req, res) => {
  const { keyword, orKey, model, prompt } = req.body;

  if (!prompt) {
    return res.status(400).json({ error: 'Prompt is required.' });
  }

  try {
    let resultText = '';
    if (orKey) {
      resultText = await queryOpenRouter(orKey, model, prompt);
    } else {
      resultText = await queryGemini(prompt);
    }

    let cleanedText = resultText.trim();
    if (cleanedText.startsWith('```')) {
      cleanedText = cleanedText.replace(/^```json\s*/i, '').replace(/```$/, '').trim();
    }

    const parsedResult = JSON.parse(cleanedText);
    res.json(parsedResult);
  } catch (error: any) {
    console.error('Keywords error:', error);
    res.status(500).json({ error: error.message || 'An error occurred generating keywords.' });
  }
});

// Setup Vite in development or serve static in production
const isProduction = process.env.NODE_ENV === 'production';

if (!isProduction) {
  const { createServer: createViteServer } = await import('vite');
  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: 'spa',
  });
  app.use(vite.middlewares);
} else {
  const distPath = path.join(process.cwd(), 'dist');
  app.use(express.static(distPath));
  app.get('*', (req, res) => {
    res.sendFile(path.join(distPath, 'index.html'));
  });
}

app.listen(PORT, '0.0.0.0', () => {
  console.log(`[YTInsight Server] Running at http://localhost:${PORT}`);
});
