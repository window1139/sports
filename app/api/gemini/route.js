import { NextResponse } from "next/server";

const MODEL_ID = process.env.GEMINI_MODEL_ID || "gemini-2.0-flash";
const ENV_MODEL_URL = process.env.GEMINI_URL || "";

function normalizeUrl(url) {
  if (!url) return "";
  return url.includes(":generateContent") ? url : `${url}:generateContent`;
}

const DEFAULT_MODEL_URL =
  normalizeUrl(ENV_MODEL_URL) ||
  `https://generativelanguage.googleapis.com/v1beta/models/${MODEL_ID}:generateContent`;

async function callGemini(url, apiKey, prompt) {
  const resp = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }]}],
    }),
  });
  const data = await resp.json();
  return { resp, data };
}

export async function POST(request) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return NextResponse.json({ error: "GEMINI_API_KEY is not set" }, { status: 500 });
  }

  const body = await request.json();
  const prompt = body?.prompt || "";

  if (!prompt.trim()) {
    return NextResponse.json({ error: "prompt is required" }, { status: 400 });
  }

  try {
    let { resp, data } = await callGemini(DEFAULT_MODEL_URL, apiKey, prompt);

    // If the configured model is not found/unsupported, fall back once to 1.5-flash.
    if (resp.status === 404 || resp.status === 400) {
      const fallbackUrl =
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent";
      if (DEFAULT_MODEL_URL !== fallbackUrl) {
        ({ resp, data } = await callGemini(fallbackUrl, apiKey, prompt));
      }
    }

    if (!resp.ok) {
      const message = data?.error?.message || "Gemini API request failed";
      return NextResponse.json({ error: message, detail: data }, { status: resp.status });
    }

    const text =
      data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join("\n") ||
      "응답을 파싱하지 못했습니다.";

    return NextResponse.json({ text, raw: data });
  } catch (err) {
    return NextResponse.json({ error: "Gemini 요청 중 오류가 발생했습니다." }, { status: 500 });
  }
}
